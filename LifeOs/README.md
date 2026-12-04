# Life OS

Meu painel pessoal: rotina, financeiro, estudos, carreira, projetos e vida pessoal. Ele tem **Open Finance (Meu Pluggy, somente leitura)** e pode ser instalado no iPhone como app.

## Arquitetura

| Peça | Tecnologia | Para quê |
|---|---|---|
| Site | GitHub Pages (`main`, raiz) | Hospeda o app de graça, com link fixo |
| Login | Firebase Authentication (Google, só o meu e-mail) | Só eu entro |
| Banco | Cloud Firestore `users/{uid}/...`, com cache offline | Sincroniza celular e computador |
| Open Finance | Cloudflare Worker (`worker/`) + Meu Pluggy | Guarda o segredo da Pluggy e entrega o extrato só para mim |
| App no celular | PWA (`manifest.webmanifest`, `sw.js`, `icons/`) | Adicionar à Tela de Início |

O repositório é **público** e não tem nenhum dado meu.
- O `config.js` tem a configuração pública do Firebase. Ela não é segredo: quem protege os dados é o login junto com o `firestore.rules`.
- O `PLUGGY_CLIENT_SECRET` fica **só** na Cloudflare, como *Secret*.

```
index.html            app inteiro (telas, lógica e visual)
config.js             firebaseConfig, e-mail permitido e endereço do Worker
firestore.rules       regras do banco (só o meu e-mail)
sw.js                 service worker (busca sempre a versão nova; cache só sem internet)
manifest.webmanifest  nome, cores e ícones do app
icons/                ícones (inclui apple-touch-icon)
worker/src/index.js   Worker da Cloudflare que conversa com a Pluggy
wrangler.toml         configuração do Worker (sem segredos)
```

---

## Passo a passo

### 1. GitHub
1. Crie o repositório **público** `LifeOs` (github.com → New repository).
2. Clique em **uploading an existing file** e arraste todos os arquivos e pastas deste projeto. **Não** envie o arquivo `life-os-backup-*.json`.
3. Vá em **Settings → Pages → Branch: `main` / `(root)` → Save**. O site fica em `https://sofiamiranda08.github.io/LifeOs/`.

### 2. Firebase (no seu Google)
1. Entre em console.firebase.google.com → **Adicionar projeto** (ex.: `life-os-sofia`). O Google Analytics pode ficar desligado.
2. Na página inicial do projeto, clique em **</> (Web)** → apelido `life-os` → **Registrar app**. Copie o bloco `firebaseConfig` e me mande, ou cole no `config.js`. Não é segredo.
3. **Authentication → Começar → Método de login → Google → Ativar → Salvar**.
4. **Authentication → Configurações → Domínios autorizados → Adicionar domínio:** `sofiamiranda08.github.io`
5. **Firestore Database → Criar banco de dados →** região `southamerica-east1 (São Paulo)` → modo de produção.
6. **Firestore → Regras:** apague o que estiver lá, cole o conteúdo de `firestore.rules` e clique em **Publicar**.

### 3. Meu Pluggy (Open Finance)
1. Em **meu.pluggy.ai**, crie a conta e conecte o seu banco. A autorização acontece **no app do próprio banco**, nunca em outro lugar.
2. Em **dashboard.pluggy.ai**, crie uma aplicação. Depois vá em **Aplicações → Demo → Conectar conta → MeuPluggy**. Isso gera o **item ID**.
3. Me mande o **Client ID** e o **item ID**, que não são segredo. O **Client Secret** fica com você.

### 4. Cloudflare Worker
1. Em dash.cloudflare.com, vá em **Workers & Pages → Criar → Importar um repositório** e escolha o repositório `LifeOs`. Ele usa o `wrangler.toml` da raiz.
2. No Worker criado, vá em **Configurações → Variáveis e segredos → Adicionar**. Tipo **Secret**, nome `PLUGGY_CLIENT_SECRET`, valor = o seu Client Secret.
3. Copie o endereço do Worker (algo como `https://life-os.SEU-NOME.workers.dev`) e me mande.
4. Teste: abrir `/` deve mostrar `{"ok":true,...}` e abrir `/sync` deve dar erro 401 (sem login).

### 5. Entrar e trazer os dados
1. Abra o site e clique em **Entrar com o Google** (só `sofiaprojetos20@gmail.com` entra).
2. Clique no seu nome → **Escolher backup** → selecione o arquivo `life-os-backup-*.json`. No fim aparece uma conferência dos totais.
3. Na tela inicial, o cartão do banco busca o extrato sozinho. O que ele não reconhecer vai para a fila **"N lançamentos novos esperam você classificar"**.

---

## Instalar no iPhone
Abra o site no **Safari** → botão **Compartilhar** → **Adicionar à Tela de Início** → **Adicionar**.
Na primeira vez, entre com o Google dentro do app instalado.

## Open Finance: como funciona
- **Somente leitura:** o app só lê saldo e extrato. Nunca move dinheiro.
- **Busca no banco:** o Meu Pluggy busca no banco **uma vez a cada 24 horas** e não dá para forçar. O app consulta sozinho ao abrir, no máximo a cada 4 horas.
- **Fila de classificação:** para cada lançamento desconhecido, você escolhe entre Gasto, Conta paga, Renda ou Ignorar. A opção "Lembrar da próxima vez" cria uma regra pelo nome. Nomes genéricos como "Pix enviado" nunca viram regra.
- **Sem duplicar:**
  - Cada lançamento do banco tem um código (`h`) e uma impressão digital (data, valor, entrada ou saída e nome). Trocar entre CSV e Pluggy não importa de novo.
  - Se você já anotou à mão um gasto de mesmo valor (de 2 dias antes até 3 depois), o app pergunta **"Você já anotou esse gasto? É este: …"** e liga os dois.
  - Contas e rendas marcadas à mão são confirmadas quando o banco mostrar o pagamento.
- **Plano B:** quando a Pluggy estiver fora do ar, use **Importar CSV do banco** na folha do Open Finance.
- **Conferência:** saldo do banco + rendas que faltam cair − contas que faltam pagar − investimento do mês − anotados à mão sem par no banco = **disponível de verdade**.
- **Renovação:** a autorização vale **1 ano**. O app avisa 30 dias antes. Para renovar, repita o passo 3.2. Se o item ID mudar, troque em `wrangler.toml` (`PLUGGY_ITEM_ID`).

## Atualizar o app
Edite os arquivos no GitHub. Ao mudar algo no app, aumente `APP_VERSION` no `index.html` e `VERSAO` no `sw.js`. O número aparece em **Minha conta → Versão do app**.
