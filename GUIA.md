# Guia de manutenção e segurança

## Onde estão as informações

- GitHub: https://github.com/cleberpaizante/comprovantes-venda — código do sistema.
- Vercel: https://vercel.com/estoque1/comprovantes-venda — hospedagem, configurações e histórico de deploys.
- Turso: https://turso.tech/ — banco com produtos, vendas e nome da empresa.
- Cópia local: pasta `comprovantes-venda-recuperado` em Documentos.

O repositório do GitHub é público. Nunca coloque nele senhas, tokens, arquivos `.env.local` ou bancos com dados de clientes.

## Alterações e deploy

1. Abra a pasta local do projeto no VS Code.
2. Faça as alterações e teste-as antes de publicar.
3. Faça um commit e envie-o para a branch `master` do GitHub.
4. Confira no painel da Vercel se o novo deploy de produção terminou com sucesso.
5. Abra o sistema e teste a alteração. Um commit apenas local não publica o site.

A Vercel está vinculada ao GitHub; envios futuros para `master` devem iniciar um deploy. Confirme no painel, pois uma falha de conexão ou de compilação pode impedir a publicação.

## Backup e recuperação

- O GitHub guarda o código, **não** as vendas do Turso. Faça e teste backups do banco separadamente, usando os recursos disponíveis no seu plano Turso.
- Guarde os backups em local privado e seguro; eles podem conter informações de clientes.
- Para restaurar o código em outro computador, clone o repositório GitHub e configure as variáveis de ambiente separadamente. A cópia recuperada da Vercel não contém os commits antigos.
- Antes de restaurar um backup do banco, confirme o banco de destino: a restauração pode substituir dados mais recentes.

## Segurança

- O sistema não possui autenticação geral: quem tiver acesso ao endereço pode consultar ou alterar dados. Use proteção de acesso apropriada antes de expô-lo.
- A senha de administrador protege a exclusão de vendas, não o acesso ao sistema inteiro.
- Mantenha `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `ADMIN_DELETE_PASSWORD` nas variáveis de ambiente da Vercel, nunca no GitHub ou em conversas.
- Se um token ou senha for exposto, substitua-o. Para o token do Turso, crie outro, atualize a Vercel, invalide o token exposto conforme as opções disponíveis e faça um novo deploy; confirme que o sistema conecta ao banco.
- Ative autenticação em duas etapas nas contas GitHub, Vercel e Turso e mantenha os códigos de recuperação em local seguro.
- Confira periodicamente os acessos às contas e os backups.

O sistema emite comprovantes sem valor fiscal; não emite NF-e ou NFC-e.
