# Sinais Vitais — Enfermaria

Aplicação web standalone (**HTML, CSS e JavaScript puros**, sem backend e sem build) para acompanhamento diário de sinais vitais de pacientes de enfermaria, pronta para hospedar no **GitHub Pages** e usar offline no celular via **"Adicionar à Tela de Início"**.

## Privacidade (Zero Backend)

- Todos os dados são armazenados exclusivamente no `localStorage` do seu navegador.
- **Nunca informe ou armazene o nome completo do paciente** — identifique apenas por **Leito** (ex.: `Leito 01`, `Leito 02`) e uma **tag curta opcional** (ex.: iniciais ou número da enfermaria).
- No Safari (iPhone/iPad), o sistema pode limpar o `localStorage` após períodos sem uso. Utilize regularmente o botão **Backup** para copiar ou baixar o arquivo `.json`.

## Funcionalidades

1. **Gestão de Leitos**
   - Criação, edição e troca rápida entre leitos.
   - Ações de alta: **Limpar na alta** ou **Arquivar na alta** (com restauração posterior).
   - **Backup / Restaurar (JSON)** com validação e modos **Mesclar** ou **Substituir tudo**.

2. **Entrada de Dados**
   - **Evolução unificada (`# CONTROLES` + `#LAB`):** cole diretamente os resumos diários com ou sem ano (ex.: `(11/12): AFEBRIL | FC 61-79 BPM | PAS 110-163 MMHG | PAD 60-93 MMHG | SPO2 94-99%` e `(14/12/2026): HB 15,25 HT 44,31 | LEUCO 11660 | PLAQ 374800 | CR 0,7 | ... | HEMOCULTURA Não houve crescimento`). Suporta separação por `/`, `|`, espaço, milhares com ponto (`205.000`), vírgula decimal (`0,0`), inversão `MÁX-MÍN` / `MÍN-MÁX` e virada dez/jan.
   - **Gemini → Colar Texto:** prompt de 1 toque + suporte a linhas com `|`, Markdown, TSV, CSV `;`, listas com marcadores, JSON e texto bruto do prontuário.
   - **Inserção Manual Rápida** e **Foto / OCR local (`Tesseract.js`, opcional)**.
   - **Tela de Conferência:** revisão editável antes de salvar (sinais horários, controles diários e exames), re-extração de texto e deduplicação automática (`Novo`, `Mesclar`, `Duplicado`).

3. **Gráficos Empilhados (`Chart.js`)**
   - Filtro de escopo (**Tudo**, **Controles**, **Exames**) e período (**3 dias**, **7 dias**, **Tudo**).
   - **Controles:** faixas diárias **Máx–Mín** (ou curvas contínuas horárias) para **FC**, **PAS/PAD** e **SpO₂**, faixa de status **Afebril/Febril** (e linha `37,8 °C` quando houver temperatura numérica) e **Glicemia Capilar** (quando registrada).
   - **Exames Laboratoriais (`#LAB`):** filtro por categoria (**Todos**, **Hemo/Infec**, **Renal/Elet**, **Hepático/Panc**), faixas de referência e cartões para culturas/exames qualitativos.
   - **Exportar PNG:** gera imagem única limpa (2×) com controles e/ou exames.

4. **Gerador de Texto para Evolução**
   - Gera **Controles** (ordem cronológica crescente, `MÁX-MÍN`), **Exames (`#LAB`)** padronizados ou **Tudo** combinado, com cópia em 1 toque.
   - Seletor `EUPNEICA` / `EUPNEICO`, interruptor para **Incluir Glicemia no resumo** (`*` fora de `70–140 mg/dL`) e opção configurável para FR ausente.

## Publicação no GitHub Pages

1. No repositório do GitHub, acesse **Settings → Pages**.
2. Em **Source**, selecione **Deploy from a branch**, escolha a branch `main` e a pasta `/ (root)`.
3. Clique em **Save**. Todos os caminhos do app são relativos (`./`), funcionando corretamente em `https://<usuario>.github.io/Graficos_Evolucoes/`.

## Uso Offline no Celular ("Adicionar à Tela de Início")

- **iPhone / iPad (Safari):** abra o link publicado → toque em **Compartilhar** → **Adicionar à Tela de Início**.
- **Android (Chrome):** abra o link publicado → menu `⋮` → **Adicionar à tela inicial** / **Instalar app**.
- `Chart.js` e `Tesseract.js` já ficam embutidos localmente na pasta `vendor/`. Os arquivos de idioma do OCR (`por`/`eng`) são salvos em cache pelo Service Worker e IndexedDB após o primeiro uso com internet.

## Executar Localmente

Basta servir a pasta com qualquer servidor estático HTTP (ex.: `python3 -m http.server 8765`) e abrir `http://localhost:8765/`.