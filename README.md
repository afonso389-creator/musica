# Música

App de música **sem anúncios** com recomendações que aprendem com o que ouves, saltas e marcas como gosto.
Funciona no browser (PC e telemóvel) e pode ser instalada como app (PWA).

**Abrir:** https://afonso389-creator.github.io/musica/

## Fontes de música (tudo online, nada é descarregado)

| Fonte | O quê | Duração |
|---|---|---|
| Deezer (API pública) | Catálogo de artistas grandes, pesquisa, tops por género | Pré-visualização de 30 s |
| Spotify (a tua conta Premium) | Toca as músicas da Deezer completas, encontradas por ISRC/título | Completa |
| Jamendo | Artistas independentes, licença Creative Commons | Completa |

## Configurar (uma vez)

- **Spotify:** em developer.spotify.com/dashboard cria uma app, com Redirect URI `https://afonso389-creator.github.io/musica/`, ativa Web API + Web Playback SDK e cola o Client ID em Definições.
- **Jamendo:** cria uma app em devportal.jamendo.com e cola o Client ID em Definições.
- Opcional: define as variáveis do repositório `SPOTIFY_CLIENT_ID` e `JAMENDO_CLIENT_ID` (Settings → Variables) para virem preenchidas.

## Desenvolvimento

```
npm install
npm run dev      # http://127.0.0.1:5173
npm run build
npm run e2e      # teste no browser com a Deezer simulada (precisa de `npx playwright install chromium` e `npm run preview`)
```

Estrutura: `src/lib` (dados, Deezer, Jamendo, Spotify, motores de reprodução, estado), `src/recommender` (motor de recomendação), `src/ui` (ecrãs), `src/modes` (modos: estudo, treino, …).
