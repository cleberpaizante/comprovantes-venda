# Comprovante de Venda

Sistema de venda rápida com Next.js, TypeScript, Tailwind CSS e SQLite/libSQL. Emite apenas comprovantes **sem valor fiscal**; não emite NF-e ou NFC-e.

**Acesse o sistema:** [comprovantes-venda.vercel.app](https://comprovantes-venda.vercel.app). É necessário entrar com uma conta Vercel autorizada.

Para orientações de publicação, backup e segurança, consulte o [guia de manutenção](GUIA.md).

## Banco e execução local

Crie um banco no [Turso](https://docs.turso.tech/sdk/ts/guides/nextjs) e configure `.env.local`:

```env
TURSO_DATABASE_URL=libsql://URL-DO-BANCO
TURSO_AUTH_TOKEN=TOKEN-DO-BANCO
```

Não publique o token. Em seguida, execute `npm install` e `npm run dev` e acesse `http://localhost:3000`. As tabelas são criadas automaticamente no primeiro acesso. Para testes locais, também é possível usar `TURSO_DATABASE_URL=file:local.db`, sem token; esse arquivo não deve ser usado para persistência na Vercel.

Configure o nome da empresa antes da primeira venda. O nome do comprador é obrigatório nas novas vendas e aparece no comprovante. Vendas anteriores permanecem sem nome. Os preços são registrados em centavos e quantidades com até três casas decimais. Os itens das vendas são preservados mesmo após edição ou exclusão dos produtos. O histórico permite buscar por comprador, produto, pagamento, empresa ou data.

Cada venda possui um número sequencial de nove dígitos, também impresso como código de barras Code 128. Digite ou leia o código no campo de busca do histórico. Vendas antigas recebem números na primeira execução após a atualização; reimprima os comprovantes para incluir seus códigos. O contador é próprio de cada banco: bancos locais e remotos distintos podem gerar os mesmos números. O limite é 999999999.

Para excluir vendas, configure `ADMIN_DELETE_PASSWORD` no servidor com uma senha única e forte de pelo menos 8 caracteres (12 ou mais são recomendados). A exclusão é permanente, remove os itens e não reutiliza o número da venda. Após cinco senhas incorretas, a exclusão fica bloqueada por 15 minutos para todos os usuários; esse limite não substitui proteção de acesso ao sistema.

## Vercel

Importe o projeto na Vercel e configure `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `ADMIN_DELETE_PASSWORD` como variáveis de ambiente do projeto. Faça um novo deploy após alterá-las. O armazenamento local da Vercel não é persistente; use o banco remoto.

**Atenção:** o sistema não possui login próprio. A aplicação publicada utiliza a autenticação da Vercel para restringir o acesso. Em outras instalações, configure uma proteção de acesso externa apropriada: sem ela, qualquer pessoa com acesso ao endereço poderá consultar e alterar produtos, vendas e configurações.

## Impressão

O botão de impressão usa a janela de impressão do navegador. Instale o driver da impressora, selecione papel de 80 mm, escala de 100% e desative cabeçalhos e rodapés do navegador. Confira margens, largura útil e leitura do código de barras em uma impressão de teste. A compatibilidade com a impressora Perto depende do modelo, do driver e da configuração; corte automático e impressão silenciosa não são garantidos pelo navegador.
