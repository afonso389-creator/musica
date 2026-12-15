# Interface comum dos modos

Cada modo entrega `/mnt/project-files/modos/<id>/src/` com `index.ts` que faz `export const mode: MusicMode`
(ver `modeTypes.ts` nesta pasta). Regras:

- Importa tipos de `../../recommender/types` e `../modeTypes` (na app: `src/modes/<id>/` ao lado de `src/modes/modeTypes.ts`).
- Sem fetch/JSONP próprio: usa `host.jamendo`, `host.deezerSearch`, `host.deezerPlaylists`, `host.deezerChart`.
  Spotify é só leitor (a API de playlists do Spotify já não está disponível para apps novas).
- O componente desenha o ecrã do modo dentro de `.view` (largura total, fundo escuro da app, cor de destaque `mode.accent`).
  CSS num ficheiro `<id>.css` importado pelo componente, com classes prefixadas pelo id (ex. `.treino-…`).
- Toca com `host.playQueue(...)`; para modos contínuos, quando `host.remaining < 3` chama `host.appendQueue(...)`.
- Previews de 30 s: se `!host.fullLengthDeezer`, prefere Jamendo; pode usar Deezer se o modo fizer sentido com excertos (ex. Festa/Descoberta).
- Ids das faixas: `${source}:${id}` (já vêm assim do host).
- Texto todo em PT-PT. Sem dependências além de React.
