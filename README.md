# FinManager

Gestão financeira da lojinha e dos serviços gráficos da escola de reforço:
produtos com estoque, vendas à vista e fiado, compras, serviços, aportes,
clientes de fiado e dashboard com saldo, faturamento e lucro.

O acesso é por **login (e-mail/senha)** e cada conta enxerga apenas os
próprios dados: todo documento no Firestore carrega `userId` e as regras
(`firestore.rules`) permitem leitura/escrita somente ao dono.

## Stack

- React 19 + TypeScript (strict) + Vite
- Firebase Authentication (e-mail/senha) e Cloud Firestore
- CSS Modules com design tokens (`src/index.css`)
- Testes: Vitest (unitários) e testes de regras com o emulador do Firebase

## Como rodar

Pré-requisitos: Node 22+ e um projeto Firebase com Authentication
(e-mail/senha) e Firestore ativados.

```bash
npm ci
cp .env.example .env.local   # preencha com a config do seu projeto
npm run dev
```

### Desenvolvimento com emuladores (sem tocar nos dados reais)

```bash
npm run emulators            # Auth (9099) + Firestore (8080), projeto demo
npm run seed:emulator        # cria usuário e dados fictícios no emulador
VITE_FIREBASE_USE_EMULATOR=1 npm run dev
```

Usuário fictício do seed: `loja@exemplo.com` / `senha123`.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Typecheck + build de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | Apenas o TypeScript |
| `npm test` | Testes unitários (Vitest) |
| `npm run test:rules` | Testes das regras do Firestore no emulador |
| `npm run emulators` | Sobe Auth + Firestore emulados |
| `npm run seed:emulator` | Popula o emulador com dados fictícios |

## Variáveis de ambiente

Veja `.env.example`. As variáveis `VITE_FIREBASE_*` identificam o projeto
Firebase (a apiKey web é um identificador público; a proteção real vem do
login + regras). O arquivo `.env` **não** é versionado.

## Segurança e dados

- **Login obrigatório**: o app só abre com sessão ativa; sair fica no rodapé do menu.
- **Dono nos dados**: `userId` em `transactions`, `products`, `customers` e `categories`; repositórios filtram por dono e recusam escrita sem dono ou de outra conta.
- **Regras versionadas**: `firestore.rules` (dono-only + validação de tipos) e `firestore.indexes.json`, com testes em `tests/rules/`.
- **Backup**: em Configurações, baixe/importe o backup completo em JSON. A Zona de Perigo baixa um backup e pede a senha antes de apagar qualquer coisa.
- **Migração de dono** (dados antigos sem `userId`): `scripts/migrate-owner.mjs` (dry-run → backup fora do repo → `--apply` → `--check`) e `scripts/check-owner-fields.mjs`. Publique as regras novas **somente depois** da migração, senão os dados antigos ficam inacessíveis.
- **Dinheiro em centavos** (Etapa 1B): todos os valores são guardados e calculados em centavos inteiros (`valueCents`, `costPriceCents` etc.); o app lê dados antigos em reais (dual-read) e grava sempre em centavos. Para converter os dados antigos de uma vez: `scripts/migrate-cents.mjs` (dry-run → `--apply --backup <arquivo fora do repo>` → `--check`), no mesmo padrão seguro da migração de dono. Rode a migração de dono **antes** desta. Transações têm forma de pagamento (Pix, dinheiro, cartão, fiado) e data editável; o dashboard separa competência (data da venda) de caixa (data do recebimento), aportes não contam como receita e o lucro usa o custo da época da venda.
- **Cadastro de contas**: crie a conta da loja uma vez e depois desative novos cadastros no console (Authentication → Settings → "Enable create (sign-up)").

## Deploy

O front é uma SPA estática (build em `dist/`), publicável em qualquer
hospedagem estática (Vercel, Firebase Hosting etc.) com as variáveis
`VITE_FIREBASE_*` configuradas. Regras e índices:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

## Estrutura

```
src/
  domain/          entidades, interfaces, serviços e casos de uso
  infrastructure/  Firebase (config, repositórios, backup) e rotas
  presenters/      contextos, páginas, componentes e hooks
tests/rules/       testes das regras do Firestore
scripts/           migração de dono, conferência, seed do emulador
```
