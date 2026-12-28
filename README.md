# O Aluguel Vazio (1970) — Survival Horror 3D

Jogo de terror de sobrevivência em primeira pessoa 3D feito com **Three.js** em módulos ES nativos (sem etapa de build, pronto para servidor local ou GitHub Pages).

## Como Jogar

### Opção 1 — Abrir pelo navegador (servidor local)
No terminal dentro da pasta do projeto:
```bash
python -m http.server 8080
```
Depois abra `http://127.0.0.1:8080/index.html` no navegador.

### Opção 2 — GitHub Pages
Com o GitHub Pages ativado na branch `main` (pasta raiz `/`), basta abrir o link público diretamente no navegador.

## Controles
- **WASD** — Andar
- **Mouse** — Olhar (clique na tela para travar o cursor)
- **Shift** — Correr (gera ruído e atrai a entidade)
- **C** — Agachar / Modo Furtivo
- **E** — Interagir / Abrir gavetas, baús e portas / Esconder em armários / Reparar geradores
- **F** — Ligar / Desligar Lanterna (aponte rápido no rosto da entidade quando ela aparecer!)
- **R** — Trocar pilha reserva
- **TAB / J** — Abrir Diário de Notas & Progresso
- **Scroll / E** — Sintonizar Rádio AM de 1970
- **ESC** — Pausar / Soltar o mouse

## O que tem nesta versão
- **Casa de 4 níveis**: Porão, Térreo (+ Lavanderia e Garagem), 2º Andar e **Sótão** (com paredes em empena triangular e janela circular real).
- **Prólogo jogável às 22:40** (casa iluminada) → apagar luzes → dormir → corte para **03:33** com rádio AM de 1970 e primeiro jumpscare.
- **IA com Patrulha A\* em 4 andares (82 waypoints)**: a entidade patrulha corredores, abre portas, investiga ruídos (passos correndo, portas, máquina de lavar) e reage à furtividade (`[C]` e armários com lanterna apagada).
- **2 Geradores estilo Among Us** (Cozinha e Sótão), **3 tábuas pregadas na porta** (+ Martelo escondido), **18 móveis/gavetas/baús vasculháveis** e **1 Chave Mestra** escondida.
- **Diário de Investigação (`[TAB]` / `[J]`)**: releia todas as 9 notas encontradas e acompanhe o progresso completo da fuga.
- **Dificuldade (`Normal` / `Pesadelo`)**, **Qualidade de Sombras (`Alta` / `Média` / `Baixa`)**, configurações e **Recorde Pessoal de Fuga** salvos em `localStorage`.
- **Motor otimizado**: texturas procedurais assíncronas com tela de carregamento 1970, mapas auxiliares 256² (~50% menos VRAM), batching de geometria estática por material e **100% em Português (PT-BR)**.

## Estrutura do Projeto
- `index.html` — Interface, HUD, Diário, Menu e estilos
- `src/three.js` — Re-export canônico do Three.js r170
- `src/manifest.js` — Manifesto da casa, colisores, waypoints, `FramePool` e `ResourceRegistry`
- `src/textures.js` — Texturas PBR procedurais, PMREM e UVs planares
- `src/audio.js` — Motor Web Audio API híbrido + oclusão em 4 andares + rádio AM 1970
- `src/world.js` — Construção da casa, Sótão em empena e batching estático
- `src/physics.js` — Escadas (Porão, Principal e Sótão), colisões circulares, portas e raycast
- `src/minigame.js` — Minigame 2D dos Geradores (fios + disjuntores)
- `src/ai.js` — Rig articulado da entidade, Pathfinder A\*, Aparições e Horror Director
- `src/main.js` — Loop principal, carregamento assíncrono, Diário, HUD e controles
