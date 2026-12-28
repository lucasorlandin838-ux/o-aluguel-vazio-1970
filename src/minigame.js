import { clamp } from './manifest.js';

// Colorblind-safe Okabe-Ito + stamped symbol + wire gauge definitions for 2D Wire Repair
const WIRE_CHANNELS = Object.freeze([
  { id: 0, name: 'VERMELHO', hex: '#d55e00', color: '#d55e00', glow: '#ff9044', sym: '▲', symbol: '▲', gauge: '12G', width: 7, dash: [] },
  { id: 1, name: 'AZUL',     hex: '#0072b2', color: '#0072b2', glow: '#4db8ff', sym: '■', symbol: '■', gauge: '14G', width: 6, dash: [14, 4] },
  { id: 2, name: 'AMARELO',  hex: '#e6b800', color: '#e6b800', glow: '#ffe45e', sym: '●', symbol: '●', gauge: '10G', width: 8, dash: [8, 4] },
  { id: 3, name: 'VERDE',    hex: '#009e73', color: '#009e73', glow: '#4ce6ba', sym: '◆', symbol: '◆', gauge: '16G', width: 5, dash: [] },
  { id: 4, name: 'VIOLETA',  hex: '#cc79a7', color: '#cc79a7', glow: '#f5b0d6', sym: '✚', symbol: '✚', gauge: '18G', width: 5, dash: [10, 5] }
]);

class BreakerMinigame {
  constructor(canvas, audio, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.audio = audio;
    this.hooks = hooks;
    this.tier = 1;
    this.outageNumber = 0;
    this.requiredPairs = 3;
    this.requiredBreakers = 2;
    this.leftSockets = [];
    this.rightSockets = [];
    this.breakers = [];
    this.activeIdx = -1;
    this.selectedIdx = -1;
    this.pointerDownPos = { x: 0, y: 0 };
    this.pointerPos = { x: 0, y: 0 };
    this.isDragging = false;
    this.capturedPointerId = null;
    this.completing = false;
    this.completeTimer = 0;
    this.sparks = Array.from({ length: 64 }, () => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.4, col: '#ffd275' }));
    this.bindEvents();
  }

  clientToLogical(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) * (720 / Math.max(1, r.width)), 0, 720),
      y: clamp((e.clientY - r.top) * (520 / Math.max(1, r.height)), 0, 520)
    };
  }

  generateBoard(outageNum) {
    this.outageNumber = outageNum;
    this.tier = clamp(outageNum, 1, 3);
    this.requiredPairs = this.tier === 1 ? 3 : (this.tier === 2 ? 4 : 5);
    this.requiredBreakers = this.tier === 1 ? 2 : (this.tier === 2 ? 3 : 4);
    const hasDecoy = this.tier >= 3;
    this.activeIdx = -1;
    this.selectedIdx = -1;
    this.isDragging = false;
    this.completing = false;
    this.completeTimer = 0;

    // Build left wire sources
    this.leftSockets = [];
    const lStartY = this.requiredPairs === 3 ? 120 : (this.requiredPairs === 4 ? 95 : 82);
    for (let i = 0; i < this.requiredPairs; i++) {
      this.leftSockets.push({
        id: i, ch: i, x: 96, y: lStartY + i * (this.requiredPairs === 5 ? 88 : (this.requiredPairs === 4 ? 108 : 135)),
        snapped: false, targetSocketIdx: -1
      });
    }

    // Build right target sockets (derangement shuffle for Tier 2+, plus optional dead decoy for Tier 3)
    const order = Array.from({ length: this.requiredPairs }, (_, i) => i);
    if (this.tier >= 2) {
      for (let tries = 0; tries < 10; tries++) {
        for (let i = order.length - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          [order[i], order[j]] = [order[j], order[i]];
        }
        if (order.every((v, idx) => v !== idx)) break;
      }
      if (order.some((v, idx) => v === idx)) {
        const first = order.shift(); order.push(first);
      }
    } else {
      // Tier 1: mild swap so player actively routes wires
      [order[0], order[1]] = [order[1], order[0]];
    }

    const totalRight = this.requiredPairs + (hasDecoy ? 1 : 0);
    // Tier 3 (6 sockets) uses rStartY=82, rStep=74 to keep top socket completely clear of 56px header bar
    const rStartY = totalRight <= 3 ? 120 : (totalRight === 4 ? 95 : 82);
    const rStep = totalRight <= 3 ? 135 : (totalRight === 4 ? 108 : (totalRight === 5 ? 88 : 74));
    this.rightSockets = [];
    for (let i = 0; i < order.length; i++) {
      this.rightSockets.push({ ch: order[i], isDecoy: false, x: 430, y: rStartY + i * rStep, filled: false });
    }
    if (hasDecoy) {
      const insertAt = 2;
      this.rightSockets.splice(insertAt, 0, { ch: -1, isDecoy: true, x: 430, y: 0, filled: false });
      for (let i = 0; i < this.rightSockets.length; i++) this.rightSockets[i].y = rStartY + i * rStep;
    }

    // Build tripped breaker switches on right panel (X=555..675)
    this.breakers = [];
    const bStartY = this.requiredBreakers <= 2 ? 175 : (this.requiredBreakers === 3 ? 135 : 105);
    const bStep = this.requiredBreakers <= 2 ? 140 : (this.requiredBreakers === 3 ? 115 : 95);
    for (let i = 0; i < this.requiredBreakers; i++) {
      this.breakers.push({ id: i, label: `BRK-0${i + 1}`, x: 562, y: bStartY + i * bStep, w: 112, h: 58, on: false });
    }

    const tierLabel = document.getElementById('breaker-tier-label');
    if (tierLabel) {
      tierLabel.textContent = `PAINEL NÍVEL ${this.tier} (${this.requiredPairs} FIOS · ${this.requiredBreakers} DISJUNTORES${hasDecoy ? ' · 1 EM CURTO' : ''})`;
    }
    const statusTitle = document.getElementById('breaker-status-title');
    if (statusTitle) {
      statusTitle.className = '';
      statusTitle.textContent = `GERADOR DESLIGADO — LIGUE ${this.requiredPairs} FIOS E LEVANTE ${this.requiredBreakers} DISJUNTORES`;
    }
  }

  allWiresSnapped() {
    let c = 0;
    for (let i = 0; i < this.leftSockets.length; i++) if (this.leftSockets[i].snapped) c++;
    return c === this.requiredPairs;
  }

  allBreakersOn() {
    for (let i = 0; i < this.breakers.length; i++) if (!this.breakers[i].on) return false;
    return this.breakers.length === this.requiredBreakers;
  }

  spawnSparks(x, y, count, col = '#ffcf66') {
    let spawned = 0;
    for (let i = 0; i < this.sparks.length && spawned < count; i++) {
      const s = this.sparks[i];
      if (!s.active) {
        const a = Math.random() * Math.PI * 2;
        const spd = 75 + Math.random() * 210;
        s.active = true; s.x = x; s.y = y;
        s.vx = Math.cos(a) * spd; s.vy = Math.sin(a) * spd - 45;
        s.life = 0; s.maxLife = 0.22 + Math.random() * 0.28; s.col = col;
        spawned++;
      }
    }
  }

  tryConnect(leftIdx, rightIdx) {
    const ls = this.leftSockets[leftIdx], rs = this.rightSockets[rightIdx];
    if (!ls || !rs || ls.snapped || rs.filled) return;
    if (!rs.isDecoy && rs.ch === ls.ch) {
      ls.snapped = true; ls.targetSocketIdx = rightIdx;
      rs.filled = true;
      this.spawnSparks(rs.x, rs.y, 14, '#8effb0');
      this.audio.playWireSnap(true);
      if (this.allWiresSnapped()) {
        const st = document.getElementById('breaker-status-title');
        if (st) st.textContent = `TODOS OS ${this.requiredPairs} FIOS LIGADOS — LEVANTE OS ${this.requiredBreakers} DISJUNTORES!`;
      }
    } else {
      this.spawnSparks(rs.x, rs.y, 24, '#ff683b');
      this.audio.playWireSnap(false);
      this.hooks.onWrongWire();
    }
  }

  abortDrag() {
    this.activeIdx = -1;
    this.selectedIdx = -1;
    this.isDragging = false;
    if (this.capturedPointerId !== null) {
      try { this.canvas.releasePointerCapture(this.capturedPointerId); } catch {}
      this.capturedPointerId = null;
    }
  }

  reset() {
    this.abortDrag();
    this.completing = false;
    this.completeTimer = 0;
    this.leftSockets = [];
    this.rightSockets = [];
    this.breakers = [];
    for (let i = 0; i < this.sparks.length; i++) this.sparks[i].active = false;
  }

  bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.completing || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const p = this.clientToLogical(e);
      this.pointerDownPos = p;
      this.pointerPos = p;

      // 1. Check Breaker Switches (if all wires spliced, else warn player to finish wires first)
      for (let i = 0; i < this.breakers.length; i++) {
        const b = this.breakers[i];
        if (!b.on && p.x >= b.x - 8 && p.x <= b.x + b.w + 8 && p.y >= b.y - 8 && p.y <= b.y + b.h + 8) {
          if (!this.allWiresSnapped()) {
            this.audio.playFlashlightClick(false);
            const st = document.getElementById('breaker-status-title');
            if (st) { st.className = ''; st.textContent = 'CONECTE TODOS OS FIOS PRIMEIRO ANTES DE LEVANTAR OS DISJUNTORES!'; }
            return;
          }
          b.on = true;
          this.spawnSparks(b.x + b.w * 0.5, b.y + 12, 16, '#84ff9e');
          this.audio.playWireSnap(true);
          if (this.allBreakersOn()) {
            this.completing = true;
            this.completeTimer = 0.48;
            this.audio.playBreakerThrow(true);
            const st = document.getElementById('breaker-status-title');
            if (st) { st.className = 'ok'; st.textContent = 'GERADOR SINCRONIZADO — ENERGIA ATIVADA!'; }
          }
          return;
        }
      }

      // 2. Check Left Sockets (start drag OR select for click-to-connect)
      for (let i = 0; i < this.leftSockets.length; i++) {
        const ls = this.leftSockets[i];
        if (!ls.snapped && Math.hypot(p.x - ls.x, p.y - ls.y) <= 28) {
          this.activeIdx = i;
          this.selectedIdx = i;
          this.isDragging = false;
          try { this.canvas.setPointerCapture(e.pointerId); this.capturedPointerId = e.pointerId; } catch {}
          this.audio.playWireSnap(true);
          return;
        }
      }

      // 3. Click-Source-Then-Click-Target Accessibility Path: if a left lead is already selected, click right socket
      if (this.selectedIdx >= 0) {
        for (let j = 0; j < this.rightSockets.length; j++) {
          const rs = this.rightSockets[j];
          if (!rs.filled && Math.hypot(p.x - rs.x, p.y - rs.y) <= 30) {
            this.tryConnect(this.selectedIdx, j);
            this.selectedIdx = -1;
            return;
          }
        }
        this.selectedIdx = -1;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const p = this.clientToLogical(e);
      this.pointerPos = p;
      if (this.activeIdx >= 0) {
        if (Math.hypot(p.x - this.pointerDownPos.x, p.y - this.pointerDownPos.y) >= 8) {
          this.isDragging = true;
        }
      }
    });

    const endDrag = (e) => {
      if (this.capturedPointerId !== null) {
        try { this.canvas.releasePointerCapture(this.capturedPointerId); } catch {}
        this.capturedPointerId = null;
      }
      if (this.activeIdx < 0) return;
      const p = this.clientToLogical(e);
      if (this.isDragging) {
        for (let j = 0; j < this.rightSockets.length; j++) {
          const rs = this.rightSockets[j];
          if (!rs.filled && Math.hypot(p.x - rs.x, p.y - rs.y) <= 32) {
            this.tryConnect(this.activeIdx, j);
            break;
          }
        }
        this.selectedIdx = -1;
      }
      this.activeIdx = -1;
      this.isDragging = false;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  updateAndRender(dtWorld, nowSec) {
    if (this.completing) {
      this.completeTimer -= dtWorld;
      if (this.completeTimer <= 0) {
        this.completing = false;
        this.hooks.onPowerRestored();
        return;
      }
    }
    // Ambient fault sparks while broken (zero-alloc scan)
    if (!this.allWiresSnapped() && Math.random() < dtWorld * 2.2) {
      let unsCount = 0;
      for (let i = 0; i < this.leftSockets.length; i++) if (!this.leftSockets[i].snapped) unsCount++;
      if (unsCount > 0) {
        let pickIdx = (Math.random() * unsCount) | 0;
        for (let i = 0; i < this.leftSockets.length; i++) {
          if (!this.leftSockets[i].snapped && pickIdx-- === 0) {
            this.spawnSparks(this.leftSockets[i].x + 12, this.leftSockets[i].y, 4, '#ffd06b');
            break;
          }
        }
      }
    }
    // Update sparks
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      s.life += dtWorld;
      if (s.life >= s.maxLife) { s.active = false; continue; }
      s.vy += 420 * dtWorld;
      s.x += s.vx * dtWorld;
      s.y += s.vy * dtWorld;
    }

    const ctx = this.ctx;
    ctx.fillStyle = '#12181d';
    ctx.fillRect(0, 0, 720, 520);
    // Steel interior ribbing & divider
    ctx.strokeStyle = '#253039'; ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, 480, 488);
    ctx.strokeRect(512, 16, 192, 488);
    ctx.fillStyle = '#192229';
    ctx.fillRect(22, 22, 468, 34);
    ctx.fillRect(518, 22, 180, 34);
    ctx.fillStyle = '#9bb0be'; ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center';
    ctx.fillText('BARRAMENTO 1970 (LIGUE COR + SÍMBOLO)', 256, 43);
    ctx.fillText('DISJUNTORES', 608, 43);

    const wiresDone = this.allWiresSnapped();

    // Draw right target sockets
    for (let j = 0; j < this.rightSockets.length; j++) {
      const rs = this.rightSockets[j];
      const ch = rs.isDecoy ? null : WIRE_CHANNELS[rs.ch];
      ctx.fillStyle = rs.filled ? '#1c3826' : (rs.isDecoy ? '#2c1717' : '#1b242c');
      ctx.strokeStyle = rs.isDecoy ? '#8a3434' : ch.color;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(rs.x, rs.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = rs.isDecoy ? '#ff6454' : ch.color;
      ctx.font = 'bold 17px monospace'; ctx.textAlign = 'center';
      ctx.fillText(rs.isDecoy ? '✕' : ch.symbol, rs.x, rs.y + 6);
      ctx.fillStyle = '#8b9ba6'; ctx.font = '10px monospace';
      ctx.fillText(rs.isDecoy ? 'CURTO' : ch.gauge, rs.x + 38, rs.y + 4);
    }

    // Draw left sockets & snapped wires
    for (let i = 0; i < this.leftSockets.length; i++) {
      const ls = this.leftSockets[i];
      const ch = WIRE_CHANNELS[ls.ch];
      if (ls.snapped && ls.targetSocketIdx >= 0) {
        const rs = this.rightSockets[ls.targetSocketIdx];
        this.drawCable(ctx, ls.x, ls.y, rs.x, rs.y, ch);
      }
      const isSel = (this.selectedIdx === i || this.activeIdx === i);
      ctx.fillStyle = isSel ? '#36444e' : '#1b242c';
      ctx.strokeStyle = isSel ? '#ffffff' : ch.color;
      ctx.lineWidth = isSel ? 4 : 3;
      ctx.beginPath(); ctx.arc(ls.x, ls.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ch.color; ctx.font = 'bold 17px monospace'; ctx.textAlign = 'center';
      ctx.fillText(ch.symbol, ls.x, ls.y + 6);
      ctx.fillStyle = '#aebdc7'; ctx.font = '10px monospace';
      ctx.fillText(ch.gauge, ls.x - 40, ls.y + 4);
    }

    // Draw active dragged or click-selected wire preview
    const previewIdx = this.activeIdx >= 0 ? this.activeIdx : this.selectedIdx;
    if (previewIdx >= 0) {
      const ls = this.leftSockets[previewIdx];
      this.drawCable(ctx, ls.x, ls.y, this.pointerPos.x, this.pointerPos.y, WIRE_CHANNELS[ls.ch]);
    }

    // Draw Breaker Switches
    for (let i = 0; i < this.breakers.length; i++) {
      const b = this.breakers[i];
      ctx.fillStyle = !wiresDone ? '#191f24' : (b.on ? '#1b3824' : '#331d19');
      ctx.strokeStyle = !wiresDone ? '#3a454f' : (b.on ? '#52e07c' : '#e87c54');
      ctx.lineWidth = 2;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      // Lever toggle position (UP = ON, DOWN = TRIPPED)
      ctx.fillStyle = b.on ? '#5ef289' : (wiresDone ? '#ff7c52' : '#4a555e');
      ctx.fillRect(b.x + 14, b.on ? b.y + 8 : b.y + b.h - 24, b.w - 28, 16);
      ctx.fillStyle = '#e2e9ee'; ctx.font = 'bold 11px monospace'; ctx.textAlign = 'center';
      ctx.fillText(`${b.label}: ${b.on ? 'LIGADO' : (wiresDone ? 'CLIQUE' : 'TRAVADO')}`, b.x + b.w * 0.5, b.y + (b.on ? 44 : 22));
    }

    // Draw sparks
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      ctx.globalAlpha = 1 - s.life / s.maxLife;
      ctx.fillStyle = s.col;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  drawCable(ctx, x0, y0, x1, y1, ch) {
    const midX = (x0 + x1) * 0.5;
    ctx.save();
    ctx.strokeStyle = '#070a0d'; ctx.lineWidth = ch.width + 4;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(midX, y0 + 22, midX, y1 + 22, x1, y1); ctx.stroke();
    ctx.strokeStyle = ch.color; ctx.lineWidth = ch.width;
    ctx.setLineDash(ch.dash);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.bezierCurveTo(midX, y0 + 22, midX, y1 + 22, x1, y1); ctx.stroke();
    ctx.restore();
  }
}


export { WIRE_CHANNELS, BreakerMinigame };
