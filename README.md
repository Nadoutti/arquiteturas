# Arquiteturas

Desenhe arquiteturas de software **só com o teclado**, com atalhos no estilo do vim. Você escreve a ideia numa linha, o app organiza os blocos, e cada desenho fica salvo no seu computador como um arquivo Mermaid.

![O app aberto, com um desenho de uma loja](assets/tela.png)

Funciona offline e não envia nada para a internet. Só precisa de **Python 3.9 ou mais novo**.

## Instalar no Windows

1. Instale o Python em <https://www.python.org/downloads/>. Na primeira tela do instalador, marque **"Add python.exe to PATH"**.
2. Nesta página do GitHub, clique em **Code → Download ZIP** e extraia a pasta onde quiser.
3. Dê dois cliques em **`Arquiteturas.bat`**.

O app abre numa janela própria, no Edge ou no Chrome. A janela preta do terminal precisa ficar aberta enquanto você usa o app; para encerrar, feche-a.

Se aparecer "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo**. Isso acontece com qualquer `.bat` baixado da internet.

Para ter um atalho no menu Iniciar, abra o endereço <http://127.0.0.1:8793> no Edge ou no Chrome e use o ícone de instalar na barra de endereço. O atalho só funciona com o `Arquiteturas.bat` aberto.

## Instalar no Linux

```bash
./arquiteturas            # abre o app
./install.sh              # cria o comando `arquiteturas` e o atalho no menu
./install.sh --service    # o mesmo, e o servidor passa a iniciar com o computador
```

**macOS:** deve funcionar com `python3 server.py --open`, mas não foi testado.

## Seu primeiro desenho

1. Aperte `a`, escreva um nome e aperte `Enter`.
2. Aperte `:` e escreva `site > api > pedidos, (banco)`. Aperte `Enter`: os blocos e as setas aparecem.
3. A linha continua aberta. Escreva `pedidos > fila : avisa` e aperte `Enter`.
4. Aperte `Esc` para sair da linha e ande com `h` `j` `k` `l`.
5. Aperte `o` para criar um bloco ligado ao atual.

Tudo é salvo sozinho. Para voltar ao início, aperte `Espaço` `f` `f`. Em qualquer tela, `?` mostra os atalhos.

## Atalhos

### Linha rápida

| Você escreve | O que acontece |
|---|---|
| `a > b` | seta de a para b (`<` inverte, `<>` é ida e volta) |
| `a > b, c` | a liga em vários blocos |
| `a > (b)` | b vira um banco de dados |
| `a > b : texto` | texto na seta |
| `> b` | sai do bloco atual |
| `w`, `q` | salva, volta ao início |

`Enter` aplica e mantém a linha aberta, `Tab` completa nomes que já existem e `Esc` sai.

### No desenho

| Tecla | Ação |
|---|---|
| `h` `j` `k` `l` ou setas | anda para o bloco vizinho |
| `f` + letras | pula para um bloco ou grupo |
| `/` | busca pelo nome; aperte a letra que aparecer no bloco, ou `Enter` para o mais próximo |
| `:` | linha rápida |
| `o` `O` `a` | novo bloco depois, antes ou solto |
| `i` | renomeia |
| `c` `x` + letras | conecta, desconecta |
| `e` + letras | texto da seta |
| `t` + letras | seta tracejada ou contínua |
| `b` + letras | uma seta só, para um ou para os dois lados (para ter duas setas, use `c` em cada ponta) |
| `s` | muda a forma: caixa, banco, arredondado, losango |
| `dd` | apaga |
| `u` `Ctrl+r` | desfaz, refaz |
| `V` | seleciona vários ao andar (`Espaço` tira da seleção); depois `gs` agrupa e `d` apaga |
| `gu` | desfaz o grupo |
| `-` `Enter` | seleciona o grupo em volta, volta para o bloco |
| `gr` | gira entre horizontal e vertical |
| `zi` `zo` `zz` | zoom mais, menos, normal |
| `yy` | copia como Mermaid |
| `Espaço` `f` `f` | página inicial |

Ao digitar o nome de um bloco, `Enter` ou `Esc` confirma, e `Tab` confirma e já cria o próximo.

### Na página inicial

| Tecla | Ação |
|---|---|
| `h` `j` `k` `l` | anda |
| `Enter` | abre o desenho, ou abre e fecha a pasta |
| `za` | abre e fecha a pasta |
| `/` | filtra (`Esc` limpa) |
| `a` `A` | novo desenho, nova pasta |
| `r` `m` `d` | renomeia, move, apaga |
| `I` | importa diagramas Mermaid |

## Pastas e importação

Use uma pasta para cada projeto. São pastas de verdade, então você também pode organizá-las pelo gerenciador de arquivos. O que você apaga vai para a pasta `.lixeira`, junto dos desenhos.

Para trazer diagramas que já existem, aperte `I` e escolha um arquivo `.md` ou `.mmd`, ou uma pasta inteira. O app **copia** os diagramas e nunca muda o arquivo original. Ele entende fluxogramas e diagramas de estado simples; diagramas de sequência e ER ainda não.

Se você abrir um arquivo com algo que o app não entende, ele abre só para leitura, para não apagar nada.

## Mudar o tema

Abra o `tema.txt`, na pasta dos desenhos, e troque as cores:

```
fundo     = #16161d
destaque  = #f2c14e
```

Salve e volte ao app: a cor muda na hora. Se apagar uma linha, ela volta ao padrão. Na pasta `temas/` há um tema escuro e um claro prontos: copie o conteúdo de um deles para o seu `tema.txt`.

## Seus arquivos

Os desenhos ficam na pasta **`arquiteturas`**, dentro de Documentos. Cada um é um arquivo `.mmd` que abre em qualquer editor e que o GitHub mostra como diagrama. Para fazer backup, copie essa pasta.

- **Atualizar:** baixe a versão nova e substitua a pasta do programa. Os desenhos e o tema não ficam nela. No Linux, rode o `./install.sh` de novo se mudar a pasta de lugar.
- **Desinstalar:** apague a pasta do programa e, se não quiser mais os desenhos, a pasta `arquiteturas`. No Linux, apague também `~/.local/bin/arquiteturas` e `~/.local/share/applications/arquiteturas.desktop`; se usou `--service`, antes rode `systemctl --user disable --now arquiteturas`.

Variáveis de ambiente: `ARQUITETURAS_DIR` (pasta dos desenhos), `ARQUITETURAS_DATA_DIR` (cache das miniaturas) e `ARQUITETURAS_PORT` (porta, padrão 8793).

## Problemas comuns

- **"Não consegui usar a porta 8793"**: outro programa está usando essa porta. Defina outra em `ARQUITETURAS_PORT`.
- **"Python nao encontrado"**: instale o Python de novo e marque "Add python.exe to PATH".
- **"O servidor está fora do ar"**: o terminal do app foi fechado. Abra o app de novo; o que não tinha sido salvo é recuperado.
- **Uma tecla não funciona**: extensões como o Vimium capturam as teclas. Desative-as para `127.0.0.1`.

## Desenvolvimento

```bash
python3 -m unittest discover tests     # servidor
node --test 'tests/js/*.test.js'       # lógica (Node 22 ou mais novo)
npm install && npm test                # tudo, incluindo o navegador (precisa do Chromium)
```

## Licença

MIT. O [elkjs](https://github.com/kieler/elkjs), em `static/vendor/elkjs/`, tem licença própria (EPL-2.0).
