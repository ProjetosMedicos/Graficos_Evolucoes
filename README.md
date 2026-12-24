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

2. **Entrada de Dados 100% Local**
   - **Print / Foto (OCR offline via `Tesseract.js`):** pré-processamento em `<canvas>` oculto (escala de cinza, inversão automática para telas escuras, suavização leve 3×3 para reduzir efeito *moiré*, estiramento de contraste e upscaling 2× para baixa resolução), reconstrução de linhas por coordenadas `(x, y)` e extração ancorada nas unidades (`(MG/DL)`, `(GRAU CELSIUS)`, `(BPM)`, `(MMHG)` com `PAS/PAD` ignorando `P.A.M.`, `(PERCENTAGEM)`, `(RPM)`).
   - **Colar Texto:** compatível com o "Escanear Texto" nativo do iOS/Android ou colagem direta.
   - **Inserção Manual Rápida:** formulário compacto com atalho **Agora**.
   - **Tela de Conferência:** mini-tabela editável em 1 toque antes de salvar, com alertas de faixa e status de deduplicação (`Novo`, `Mesclar`, `Duplicado`).
   - **Deduplicação automática:** compara `DD/MM/AAAA HH:MM`; preenche apenas campos vazios em horários existentes e ignora duplicatas exatas.

3. **Gráficos Empilhados (`Chart.js`)**
   - Filtro de período (**3 dias**, **7 dias**, **Tudo**) com eixo X cronológico contínuo compartilhado.
   - **Temperatura (°C)** com linha pontilhada vermelha em **37,8 °C** (febre).
   - **Pressão Arterial (mmHg)** com PAS e PAD e preenchimento entre as curvas.
   - **Frequência Cardíaca (bpm)** e **SpO₂ (%)**.
   - **Glicemia Capilar (mg/dL)** com destaque visual para `< 70` e `> 140 mg/dL`.
   - **Exportar PNG:** gera uma imagem única limpa (2×) pronta para salvar ou compartilhar.

4. **Gerador de Texto para Evolução**
   - Ordem cronológica crescente (um dia por linha) no formato:
     `(DD/MM/AAAA): AFEBRIL | EUPNEICA | FC MÁX-MÍN bpm | PAS MÁX-MÍN mmhg | PAD MÁX-MÍN mmhg | SPO2 MÁX-MÍN %`
   - Seletor `EUPNEICA` / `EUPNEICO`, interruptor para **Incluir Glicemia no resumo** (com `*` fora de `70–140 mg/dL`) e opção configurável para FR ausente.
   - Cópia em 1 toque (dia selecionado ou todos os dias).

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