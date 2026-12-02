# Monitor de Paradas – Painel de andamento (Klabin Puma)

Painel em tempo real da parada programada (MP27 – PP02DEZ26). Sem dependências: Node 18+ e um arquivo JSON.

- Qualquer pessoa com o link acompanha ao vivo (SSE).
- Edição só com a senha de admin, validada no servidor.
- Relatório em texto/CSV e atualização instantânea para todos.

## Deploy no EasyPanel
1. Projeto → **+ Serviço → App** → origem **GitHub**: `Wagnerpila/monitor-paradas`, branch `main`, build **Dockerfile**.
2. **Ambiente**: `ADMIN_PASSWORD=<sua senha>` (obrigatório trocar).
3. **Montagens → Volume**: caminho `/data` (guarda os dados entre deploys).
4. **Domínios**: adicione o subdomínio, porta do proxy **3000**, HTTPS ativo.
5. Deploy.

## Rodar local
`ADMIN_PASSWORD=minhasenha node server.js` → http://localhost:3000

Dados em `DATA_DIR` (padrão `./data`). Para recomeçar, apague `db.json`.
