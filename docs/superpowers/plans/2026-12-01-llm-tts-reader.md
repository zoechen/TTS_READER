切入純軟體（Web / Mobile App / PWA）市場最大的優勢是零硬體包袱、迭代極快、可跨裝置無縫接軌，但同時也面臨 Apple Books、Kindle App、Readest、微信讀書等巨頭的直接競爭。要讓純軟體閱讀器憑藉「LLM + TTS」突圍，產品化必須聚焦在「瀏覽器與手機的原生優勢（算力、網路、多工）」與「差異化產品定位」上。以下是具體的產品化落地藍圖：

一、 產品定位與切入點（避免與大廠正面硬剛）通用閱讀器很難搶走 Kindle 或 Readest 的存量用戶，建議選擇一個高黏著度的垂直切入點：

「私人有聲書工作室」定位（BYOB: Bring Your Own Books）核心主張：讓用戶手上的 EPUB / PDF / 網頁長文，一鍵升級為「廣播劇級別的多角色有聲書」與「可對話的知識庫」。目標受眾：通勤聽書族、視力疲勞的網文/小說重度讀者、非虛構類商業/技術書籍學習者。「外語沉浸式伴讀器」定位核心主張：解決讀英文/日文原著時「查單字打斷心流、聽不懂連讀語速」的痛點。目標受眾：有明確付費意願的語言學習者與備考族（這群人對訂閱制的接受度最高）。

二、 純軟體架構設計（Web + Mobile 跨平台）採用 Local-First（本地優先）+ 雲端 AI 管線 的架構，能兼顧開啟速度、離線可用性與低伺服器成本：

1. 客戶端與儲存層（Web / PWA / 跨平台 App）框架選擇：以現代 Web 技術棧（如 Vue 3 / React + TypeScript）打造核心閱讀引擎（基於 EPUB.js 或自研分頁排版），透過 PWA 支援桌面與手機瀏覽器安裝，並可用 Capacitor / Tauri 低成本打包成 iOS / Android / Desktop 原生應用。本地持久化與離線快取：使用 IndexedDB（搭配 Dexie.js 或 SQLite WASM）儲存書籍檔案、閱讀進度、書籤，以及已合成的 TTS 音訊片段（Audio Blobs）與時間戳（Timestamps）。價值：同一段章節只要合成過一次，重聽或離線時完全不消耗任何雲端 API 額度，實現毫秒級響應與卡拉 OK 式逐句高亮同步。

2. AI 處理管線（LLM + TTS 協作流）第一階段：文本清洗與腳本化（輕量 LLM）背景非同步處理當前章節與下一章，剔除頁碼、註腳雜訊，並辨識「旁白」與「對話角色」，輸出結構化 JSON（包含文本、說話者 ID、情緒標籤、停頓毫秒數）。選型建議：使用低延遲、低成本模型（如 Gemini 2.5 Flash-Lite 或 GPT-4o-mini），並善用 Prompt Caching 快取整本書的人物設定表，大幅降低重複傳送上下文的費用。第二階段：串流語音合成（TTS Engine）免費層（零成本）：調用瀏覽器原生 Web Speech API，或透過 WebGPU / WASM 在客戶端運行輕量開源模型（如 Kokoro-82M / Piper），確保完全離線與零成本試用。付費層（高擬真）：串接雲端多情感 TTS（如 OpenAI TTS、ElevenLabs、Azure Neural TTS 或 Edge-TTS 替代方案），透過 WebSocket / HTTP Chunked Streaming 邊生成邊播放，將首字延遲（TTFA）壓在 500ms 以內。第三階段：防劇透語音伴讀（Voice RAG）將書籍按章節切片存入向量資料庫（或本地輕量向量檢索），每次問答強制帶入過濾條件 chapter_index <= current_chapter。支援語音輸入（Whisper / 瀏覽器原生 STT）提問，LLM 生成 100 字以內的口語化摘要，透過 TTS 直接唸給用戶聽。

三、 產品化體驗細節（決定留存率的關鍵）純軟體產品的勝敗往往在細節的「滑順度」：背景播放與鎖屏控制（Media Session API）：

這是純軟體閱讀器最容易忽略的致命傷。必須完整實作瀏覽器與手機的 Media Session API，讓用戶在鎖屏畫面、藍牙耳機按鍵上就能直接「暫停、跳轉上/下一句」，甚至自訂「長按耳機啟動 AI 語音提問」。動態聲線指派（Voice Casting）：匯入一本新書時，AI 自動掃描前幾章抓出主要角色（例如：主角、女性角色、旁白），讓用戶在開始聽書前，像選演員一樣為每個角色挑好喜歡的聲音。API Key 自帶模式（BYOK - Bring Your Own Key）：在產品早期，除了提供月費訂閱外，開放進階用戶填入自己的 OpenAI / Gemini / ElevenLabs API Key。這能瞬間吸引第一批極客與重度閱讀者作為種子用戶，並替你省下初期高昂的算力補貼。

四、 MVP 開發與驗證路線圖（建議 4 週推進）階段核心目標具體交付物

Week 1
打通「無痛聽書」閉環完善現有 EPUB 閱讀器，加入「LLM 文本清洗 + 逐句高亮同步 + 瀏覽器 Media Session 鎖屏控制」。

Week 2
加入「防劇透 AI 書僮」實作基於當前閱讀進度的章節切片檢索，支援「反白選取解釋」與「一鍵語音總結前情提要」。

Week 3
多角色演繹與音訊快取導入輕量 LLM 區分旁白與對話，串接 2～3 種雲端高擬真音色，並實作 IndexedDB 音訊快取與預載（Prefetch）。

Week 4
商業化驗證（Landing Page + 計費）接入 Stripe / 檸檬汁（Lemon Squeezy）訂閱制與額度統計（計算已消耗字數/分鐘數），發布 Product Hunt 或閱讀社群進行種子測試。


要讓純軟體閱讀器實現「多角色情感廣播劇級」的無縫聽書體驗，核心難點在於低延遲（首字播放時間 TTFA < 500ms）、角色一致性（跨章節不串音）以及DOM 高亮與音訊的時間軸精準同步。

以下為針對純軟體架構（Web / Mobile / PWA）設計的完整系統架構、資料結構與串流排程機制。

一、 系統整體架構（雙管線非同步設計）

為了不讓 LLM 的推理延遲阻塞用戶點擊播放的瞬間，系統必須拆分為「前處理與排程管線（Producer）」與「串流播放與渲染管線（Consumer）」，兩者透過本地快取（IndexedDB）與狀態機解耦。

# 專案脈絡：AI 原生電子書閱讀器 (LLM + TTS)

## 1. 產品願景與定位
* **產品形態**：純軟體跨平台電子書閱讀器（Web / PWA / Mobile App）。
* **核心價值主張**：將被動的單向閱讀，轉化為互動式、多模態的沉浸體驗（「私人有聲書工作室」與「防劇透 AI 伴讀書僮」）。
* **核心差異化亮點**：
  1. **多角色情感有聲書**：由輕量級 LLM 擔任「導演」，分析敘事語氣、說話者身份與節奏，驅動多音色情感 TTS 進行廣播劇級別的演繹。
  2. **語音優先互動書籤（「隨停隨問」）**：讀者可透過語音或耳機按鍵隨時打斷朗讀並口語提問。系統嚴格基於**當前閱讀進度（`chapter_index <= current_chapter`）**進行檢索回答以防止劇透，透過 TTS 唸出後無縫接軌繼續朗讀原文。
  3. **防劇透脈絡與知識圖譜**：背景非同步生成「隨進度解鎖」的人物關係卡，並在讀者重新打開書籍時提供 30 秒的前情提要語音播報。
  4. **本地優先與 BYOK**：透過本地 IndexedDB 快取與瀏覽器／WASM 端側 TTS 降級機制支援離線聽書；商業模式同時支援「自帶 API Key（BYOK）」與分層 SaaS 訂閱制。

---

## 2. 系統架構（雙管線非同步設計）
為確保**首字播放延遲（TTFA）小於 500ms**、跨章節音色一致性，以及 DOM 文字高亮與音訊時間軸的精準同步，系統拆分為**生產者管線（Producer）**與**消費者管線（Consumer）**，並透過本地儲存（`IndexedDB`）解耦。

```text
[EPUB / DOM 文本]
       │
       ▼ (1. 切片：3+1 滑動視窗)
┌──────────────────────────────────────────────────────────┐
│ Producer Pipeline (Web Worker / 背景執行緒)               │
│  ├─► [Character Registry] (全書角色狀態表, IndexedDB)     │
│  ├─► [LLM Script Parser] (Structured Outputs JSON Stream) │
│  └─► [TTS Synthesis Queue] (並發合成池 + AudioCache)       │
└──────────────────────────────────────────────────────────┘
       │ (寫入 Audio Blob + 逐句/逐字時間戳)
       ▼
[IndexedDB / 記憶體環形緩衝區]
       │
       ▼ (2. 預載就緒 -> 觸發播放)
┌──────────────────────────────────────────────────────────┐
│ Consumer Pipeline (Main Thread / UI 互動層)               │
│  ├─► [Web Audio API] (AudioContext 前瞻排程器)            │
│  ├─► [DOM Highlighter] (根據播放時間同步反白 DOM 範圍)     │
│  └─► [Media Session API] (鎖屏與藍牙耳機按鍵控制)          │
└──────────────────────────────────────────────────────────┘


3. 核心 TypeScript 資料結構
3.1 全書角色註冊表 (src/types/character.ts)
按書籍持久化儲存於 IndexedDB，並在呼叫 LLM 時注入 System Prompt（善用 Prompt Caching 降低成本），確保同一角色在跨章節時維持一致的聲音表現。
```
export interface BookCharacter {
  id: string;               // 唯一識別碼，例如 "char_narrator", "char_01"
  name: string;             // 角色主要名稱
  aliases: string[];        // 別名與代稱（協助 LLM 進行指代消解）
  gender: 'male' | 'female' | 'neutral';
  ageGroup: 'child' | 'youth' | 'adult' | 'elder';
  personality: string;      // 性格特徵簡述，例如 "壓抑、敏感、內向"
  voiceConfig: {
    provider: 'openai' | 'elevenlabs' | 'azure' | 'kokoro_local';
    voiceId: string;        // 綁定的 TTS 聲線 ID
    defaultPitch?: number;  // 基礎音高微調 (-20% 至 +20%)
    defaultRate?: number;   // 基礎語速微調 (0.8 至 1.2)
  };
}
```

3.2 LLM 結構化腳本輸出 (src/types/script.ts)
透過 LLM 的 Structured Outputs（JSON Schema）強制輸出結構化資料，並以串流方式（partial-json / JSONL）逐句解析。

```
export type EmotionType = 
  | 'neutral' | 'sad' | 'angry' | 'excited' 
  | 'whisper' | 'nervous' | 'sarcastic' | 'tender';

export interface ScriptSegment {
  segmentId: string;        // 唯一切片 ID，例如 "ch01_p04_s02"
  domNodeId: string;        // 對應閱讀器 DOM 節點的 `data-node-id`，用於高亮定位
  startOffset: number;      // 在該 DOM 節點內的起始字元索引
  endOffset: number;        // 在該 DOM 節點內的結束字元索引
  
  speakerId: string;        // 對應 BookCharacter.id
  isNewCharacter?: boolean; // 若為 true，觸發自動從音色池分配新聲音
  
  cleanText: string;        // 清洗後的口語文本（移除註腳編號、頁碼等雜訊）
  emotion: EmotionType;     // 情緒標籤（映射至 TTS 的 style 或 SSML 參數）
  intensity: number;        // 情緒強度 (1 至 3)
  pauseAfterMs: number;     // 句尾停頓時間（例如對話切換 400ms、段落結束 800ms）
}

```
3.3 TTS 音訊切片與快取 (src/types/audio.ts)

```
export interface AudioChunk {
  segmentId: string;        // 關聯至 ScriptSegment.segmentId
  audioBlob: Blob;          // 合成後的音訊資料 (MP3/Opus/PCM)
  durationMs: number;       // 音訊總長度（毫秒）
  wordBoundaries?: Array<{
    word: string;
    startTimeMs: number;
    endTimeMs: number;
  }>;
  status: 'pending' | 'synthesizing' | 'ready' | 'error';
}
```

將以下繁體中文版本的內容複製並儲存為專案根目錄下的 `GEMINI.md`，每次啟動 Gemini CLI 時即會自動載入此專案脈絡與技術規範：

```markdown
# 專案脈絡：AI 原生電子書閱讀器 (LLM + TTS)

## 1. 產品願景與定位
* **產品形態**：純軟體跨平台電子書閱讀器（Web / PWA / Mobile App）。
* **核心價值主張**：將被動的單向閱讀，轉化為互動式、多模態的沉浸體驗（「私人有聲書工作室」與「防劇透 AI 伴讀書僮」）。
* **核心差異化亮點**：
  1. **多角色情感有聲書**：由輕量級 LLM 擔任「導演」，分析敘事語氣、說話者身份與節奏，驅動多音色情感 TTS 進行廣播劇級別的演繹。
  2. **語音優先互動書籤（「隨停隨問」）**：讀者可透過語音或耳機按鍵隨時打斷朗讀並口語提問。系統嚴格基於**當前閱讀進度（`chapter_index <= current_chapter`）**進行檢索回答以防止劇透，透過 TTS 唸出後無縫接軌繼續朗讀原文。
  3. **防劇透脈絡與知識圖譜**：背景非同步生成「隨進度解鎖」的人物關係卡，並在讀者重新打開書籍時提供 30 秒的前情提要語音播報。
  4. **本地優先與 BYOK**：透過本地 IndexedDB 快取與瀏覽器／WASM 端側 TTS 降級機制支援離線聽書；商業模式同時支援「自帶 API Key（BYOK）」與分層 SaaS 訂閱制。

---

## 2. 系統架構（雙管線非同步設計）
為確保**首字播放延遲（TTFA）小於 500ms**、跨章節音色一致性，以及 DOM 文字高亮與音訊時間軸的精準同步，系統拆分為**生產者管線（Producer）**與**消費者管線（Consumer）**，並透過本地儲存（`IndexedDB`）解耦。

```text
[EPUB / DOM 文本]
       │
       ▼ (1. 切片：3+1 滑動視窗)
┌──────────────────────────────────────────────────────────┐
│ Producer Pipeline (Web Worker / 背景執行緒)               │
│  ├─► [Character Registry] (全書角色狀態表, IndexedDB)     │
│  ├─► [LLM Script Parser] (Structured Outputs JSON Stream) │
│  └─► [TTS Synthesis Queue] (並發合成池 + AudioCache)       │
└──────────────────────────────────────────────────────────┘
       │ (寫入 Audio Blob + 逐句/逐字時間戳)
       ▼
[IndexedDB / 記憶體環形緩衝區]
       │
       ▼ (2. 預載就緒 -> 觸發播放)
┌──────────────────────────────────────────────────────────┐
│ Consumer Pipeline (Main Thread / UI 互動層)               │
│  ├─► [Web Audio API] (AudioContext 前瞻排程器)            │
│  ├─► [DOM Highlighter] (根據播放時間同步反白 DOM 範圍)     │
│  └─► [Media Session API] (鎖屏與藍牙耳機按鍵控制)          │
└──────────────────────────────────────────────────────────┘

```

---

## 3. 核心 TypeScript 資料結構

### 3.1 全書角色註冊表 (`src/types/character.ts`)

按書籍持久化儲存於 IndexedDB，並在呼叫 LLM 時注入 System Prompt（善用 Prompt Caching 降低成本），確保同一角色在跨章節時維持一致的聲音表現。

```typescript
export interface BookCharacter {
  id: string;               // 唯一識別碼，例如 "char_narrator", "char_01"
  name: string;             // 角色主要名稱
  aliases: string[];        // 別名與代稱（協助 LLM 進行指代消解）
  gender: 'male' | 'female' | 'neutral';
  ageGroup: 'child' | 'youth' | 'adult' | 'elder';
  personality: string;      // 性格特徵簡述，例如 "壓抑、敏感、內向"
  voiceConfig: {
    provider: 'openai' | 'elevenlabs' | 'azure' | 'kokoro_local';
    voiceId: string;        // 綁定的 TTS 聲線 ID
    defaultPitch?: number;  // 基礎音高微調 (-20% 至 +20%)
    defaultRate?: number;   // 基礎語速微調 (0.8 至 1.2)
  };
}

```

### 3.2 LLM 結構化腳本輸出 (`src/types/script.ts`)

透過 LLM 的 Structured Outputs（JSON Schema）強制輸出結構化資料，並以串流方式（`partial-json` / JSONL）逐句解析。

```typescript
export type EmotionType = 
  | 'neutral' | 'sad' | 'angry' | 'excited' 
  | 'whisper' | 'nervous' | 'sarcastic' | 'tender';

export interface ScriptSegment {
  segmentId: string;        // 唯一切片 ID，例如 "ch01_p04_s02"
  domNodeId: string;        // 對應閱讀器 DOM 節點的 `data-node-id`，用於高亮定位
  startOffset: number;      // 在該 DOM 節點內的起始字元索引
  endOffset: number;        // 在該 DOM 節點內的結束字元索引
  
  speakerId: string;        // 對應 BookCharacter.id
  isNewCharacter?: boolean; // 若為 true，觸發自動從音色池分配新聲音
  
  cleanText: string;        // 清洗後的口語文本（移除註腳編號、頁碼等雜訊）
  emotion: EmotionType;     // 情緒標籤（映射至 TTS 的 style 或 SSML 參數）
  intensity: number;        // 情緒強度 (1 至 3)
  pauseAfterMs: number;     // 句尾停頓時間（例如對話切換 400ms、段落結束 800ms）
}

```

### 3.3 TTS 音訊切片與快取 (`src/types/audio.ts`)

```typescript
export interface AudioChunk {
  segmentId: string;        // 關聯至 ScriptSegment.segmentId
  audioBlob: Blob;          // 合成後的音訊資料 (MP3/Opus/PCM)
  durationMs: number;       // 音訊總長度（毫秒）
  wordBoundaries?: Array<{
    word: string;
    startTimeMs: number;
    endTimeMs: number;
  }>;
  status: 'pending' | 'synthesizing' | 'ready' | 'error';
}

```

---

## 4. 管線排程與工程實作規範

1. **「3+1」滑動視窗切片（Sliding Window Chunking）**：
* 嚴禁一次將整章文本送入 LLM（會導致極高的首字延遲）。
* 每次請求帶入**前 3 個已處理段落**作為只讀上下文（提供對話輪替線索），加上**當前 1 個目標段落**（約 150～300 字）進行結構化 JSON 輸出。


2. **字元保真與 DOM 偏移對齊**：
* LLM 嚴禁改寫或增刪原文文意，僅允許剔除無意義的排版雜訊（如 `[1]` 註腳標記），並回傳精準的 `startOffset` 與 `endOffset`。
* 實作模糊字串比對（Levenshtein distance）作為備援機制，防止 DOM 偏移量因特殊符號產生誤差。


3. **串流並發與預載機制（Streaming Concurrency & Prefetching）**：
* 將 LLM 的串流輸出直接管線化接入 TTS 佇列：一旦串流中解析出第一個完整的 `ScriptSegment` JSON 物件，立即發起該句的 TTS 請求。
* 限制 TTS 背景 Worker 的最大並發請求數（`Max Concurrency = 3`），避免觸發 API 速率限制（Rate Limit）。
* 當播放器正在播放第 $N$ 段時，背景自動預載第 $N+1$ 段的腳本與音訊並寫入 IndexedDB。


4. **無縫音訊拼接播放（Web Audio API）**：
* 禁止使用單一 `<audio>` 標籤依序切換 `src`（會產生 50～150ms 的硬體解碼卡頓）。
* 必須將 `AudioChunk.audioBlob` 解碼為 `AudioBuffer`，並透過 `AudioContext` 的前瞻排程游標 `nextStartTime` 進行微秒級精準排程：
`nextStartTime += buffer.duration + (segment.pauseAfterMs / 1000)`。


5. **優雅降級與容錯機制（Resilience）**：
* **LLM 推理超時（> 1.5s）**：跳過多角色辨識，直接使用 `char_narrator` 預設旁白聲線合成該段原文，確保播放不中斷。
* **雲端 TTS 失敗或斷網**：無縫切換至本地端引擎（瀏覽器 Web Speech API 或 WASM 版 Kokoro TTS），維持基礎聽書體驗。


6. **系統級媒體整合**：
* 完整實作瀏覽器 **Media Session API**，支援系統鎖屏控制面板、藍牙耳機播放／暫停／跳轉上下句，以及長按耳機按鍵觸發語音提問。

```

---

# 升級落地規劃：Phase 3（對外 SaaS 商業化）與 Phase 4（防劇透 AI 書僮）

> **產品定調**：對外營運 SaaS ＋「多角色有聲書」為主軸 ＋ Gemini 2.5 Flash-Lite 導演 ＋ 免費 Edge-TTS 多角色（開發/試用）＋ BYOK（OpenAI / Azure / ElevenLabs）＋ 沿用現有 `ReaderView.vue` 純淨段落排版。  
> **實施進度**：Phase 1（Web Audio 無縫播放、IndexedDB 持久化快取、失敗自動降級、PWA）與 Phase 2（Gemini 3+1 滑動視窗導演、全書角色註冊表、自動選角面板、多角色並發預載、BYOK）先行落地；以下為 **Phase 3 與 Phase 4** 的詳細規格與開發計畫。

---

## 成本基準估算（Gemini 2.5 Flash-Lite + SaaS 營運）

| 項目 | 估算基準 | 預估費用 | 備註 |
| :--- | :--- | :--- | :--- |
| **Gemini 2.5 Flash-Lite（優化版）** | 10 萬字中文小說（約 500 段，採句子 ID 錨點輸出＋關閉 thinking＋Prompt Cache） | **~$0.08 USD / 本（約 NT$2.6）** | Input ~$0.10/1M、Output ~$0.40/1M；重度用戶月聽 10 本成本 < $1 USD |
| **Supabase（Auth + Postgres + RLS）** | MVP ～ 前 500 位用戶 | **$0 → $25 / 月** | 僅存輕量結構資料，不存音訊 Blob |
| **Cloudflare R2（選配書籍原檔同步）** | 零流量費（Egress Free），$0.015/GB/月 | **$0 ～ $2 / 月** | 音訊檔一律留本地 IndexedDB，省下 95% 頻寬費 |
| **Frontend + FastAPI Gateway** | Vercel / Cloudflare Pages + Fly.io / Cloud Run | **$5 ～ $45 / 月** | 隨付費用戶線性擴展 |
| **Lemon Squeezy / Paddle（MoR）** | 每筆抽成 5% + $0.50 | **無月費** | 自動處理全球 VAT／消費稅，適合台灣團隊出海 |

---

## Phase 3：對外營運 SaaS（會員登入、跨裝置雲端同步、訂閱計費）

### 3.1 安全與法遵前置（公開站紅線）
1. **ACSM DRM 模組隔離**：透過後端環境變數 `ENABLE_ACSM=false` 關閉公開 SaaS 的 `/api/v1/acsm/fulfill` 端點（僅保留於個人自架版），公開站只接受無 DRM 的 EPUB / PDF / TXT / MD（及未來網頁匯入）。
2. **TTS 商業化分層**：
   * 免費試用層：Web Speech（零成本）＋ 限額 Edge-TTS（含自動降級 Web Speech，因應機房 IP 限流）。
   * BYOK（Pro 核心權益）：用戶自填 OpenAI / Azure / ElevenLabs / Gemini API Key，金鑰僅存於用戶瀏覽器或透過不落盤 Proxy 轉發。
   * 未來加值包（v1.2）：平台內建 Azure Neural / Gemini TTS / 自架 Kokoro GPU 池按字數計費。

### 3.2 會員與權限架構（Supabase Auth + FastAPI JWT Gateway）
* **登入方式**：Google OAuth、Email Magic Link／密碼登入；支援「未登入訪客 Local-First 試用 → 登入後一鍵將 IndexedDB 書籍進度與角色表合併至雲端」。
* **後端中介層（FastAPI）**：
  * 驗證 `Authorization: Bearer <supabase_jwt>`（透過 Supabase JWKS 公鑰快取驗證，不需每次回查 Auth 伺服器）。
  * 請求進入 `/api/v1/llm/*` 或平台 `/api/v1/tts` 前，執行 `QuotaGuard` 檢查當月剩餘字數額度；若請求帶有效 BYOK Header（如 `X-Gemini-Api-Key`）則免扣平台額度。

### 3.3 雲端資料庫 Schema（PostgreSQL / Supabase + RLS）

```sql
-- 1. 用戶方案與額度
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free',                 -- 'free' | 'pro' | 'byok_pass'
  subscription_status text not null default 'none',  -- 'none' | 'active' | 'past_due' | 'canceled'
  ls_customer_id text,
  ls_subscription_id text,
  monthly_llm_char_limit int not null default 100000,-- Free: 10萬字/月; Pro: 100萬字/月
  period_start timestamptz not null default date_trunc('month', now()),
  updated_at timestamptz not null default now()
);

-- 2. 用量流水表（計費與成本監控）
create table usage_ledger (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null,          -- 'llm_direct' | 'llm_cast' | 'ai_companion' | 'platform_tts'
  chars_used int not null,
  input_tokens int default 0,
  output_tokens int default 0,
  model text,
  created_at timestamptz not null default now()
);

-- 3. 跨裝置書目與進度（書籍原檔可選存於 Cloudflare R2）
create table user_books (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  content_hash text not null,     -- SHA-256，跨裝置辨識同一本書
  title text not null,
  author text default '',
  format text not null,
  total_chapters int not null,
  r2_object_key text,             -- 選配：開啟雲端原檔同步時才有值
  chapter_id text,
  sentence_index int default 0,
  percentage int default 0,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- 4. 全書角色註冊表（跨裝置同步配音設定）
create table book_characters (
  book_id uuid not null references user_books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  char_id text not null,
  data jsonb not null,            -- BookCharacter JSON
  updated_at timestamptz not null default now(),
  primary key (book_id, char_id)
);

-- 5. 已生成的 LLM 腳本快取（極輕量 JSON，跨裝置免重複花 Gemini 費用）
create table book_scripts (
  book_id uuid not null references user_books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  chapter_id text not null,
  paragraph_index int not null,
  segments jsonb not null,        -- ScriptSegment[] JSON
  updated_at timestamptz not null default now(),
  primary key (book_id, chapter_id, paragraph_index)
);

-- 6. 使用者偏好與破音字字典
create table user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null,        -- 不含 BYOK 明文金鑰（金鑰僅留本機或端對端加密）
  updated_at timestamptz not null default now()
);
```

* 所有資料表啟用 **Row Level Security (RLS)**：`auth.uid() = user_id`。

### 3.4 離線優先雙向同步引擎（Sync Engine）
* **同步策略（Last-Write-Wins + 增量拉取）**：
  * 前端操作一律先寫入本地 IndexedDB（確保 0 延遲與離線可用），再透過防抖佇列（Debounce 2s）以 `updated_at` 批次推上雲端。
  * 開啟 App 或重新連線時，拉取 `updated_at > last_sync_at` 的變更合併進 IndexedDB。
  * **閱讀進度衝突解方**：若手機與電腦進度不同，顯示非阻塞提示「偵測到另一裝置進度（第 X 章 XX%），是否跳轉？」而非強制覆蓋。
* **隱私與金鑰安全**：BYOK API Keys（OpenAI / Azure / ElevenLabs / Gemini）**預設僅存本機瀏覽器 `localStorage`**，不同步到資料庫。

### 3.5 訂閱方案與 Lemon Squeezy 金流串接
* **方案分層建議**：
  * **Free（$0）**：本機閱讀、Web Speech 無限、每月 10 萬字（約 1 本書）Gemini 多角色試聽、最多 3 本書角色表。
  * **Pro（$7.99 / 月 或 $69 / 年）**：每月 100 萬字 Gemini 導演額度、跨裝置雲端同步（進度／角色表／腳本／字典）、無限 BYOK（OpenAI / Azure / ElevenLabs）、防劇透 AI 書僮（Phase 4）。
* **Webhook 端點**：`POST /api/v1/billing/webhook`
  * 驗證 `X-Signature`（HMAC-SHA256）。
  * 處理事件：`subscription_created`、`subscription_updated`、`subscription_cancelled`、`subscription_payment_failed`，即時更新 `profiles.plan`、`subscription_status` 與 `monthly_llm_char_limit`。
  * 前端提供「用量儀表板」與 Lemon Squeezy Customer Portal 跳轉連結（自助改卡／退訂）。

### 3.6 Phase 3 驗收標準（預估工時：7～10 天）
- [ ] Google / Email 登入後，訪客本地書籍與進度可平滑遷移。
- [ ] 手機與桌機登入同一帳號，閱讀進度、角色配音表、LLM 腳本 5 秒內雙向同步。
- [ ] 免費帳號超過 10 萬字額度時回傳 `402 ERR_QUOTA_EXCEEDED`，前端引導升級 Pro 或切換 BYOK。
- [ ] Lemon Squeezy 測試模式（Test Mode）完成結帳 → Webhook 自動解鎖 Pro 權限。

---

## Phase 4：防劇透 AI 書僮（Voice RAG ＋ 隨停隨問 ＋ 前情提要）

### 4.1 嚴格防劇透檢索架構（Spoiler-Free RAG）
核心鐵律：**AI 絕對不能看到讀者尚未讀到的任何文字**。

1. **本地切片索引（IndexedDB `bookChunks` 表）**：
   * 匯入書籍時在背景依段落／固定視窗（每塊約 400～600 字，保留 80 字重疊）切片，記錄：
     `{ id, bookId, chapterIndex, startSentenceIndex, endSentenceIndex, text, keywords[], embedding?: Float32Array }`。
2. **雙重進度過濾器（硬性邊界）**：
   * 所有檢索強制帶入條件：
     `(chunk.chapterIndex < currentChapterIndex) OR (chunk.chapterIndex === currentChapterIndex AND chunk.startSentenceIndex <= currentSentenceIndex)`。
   * 優先採 **Hybrid Search（BM25 關鍵字 + 輕量向量相似度）**；初期可透過 Gemini Embedding (`text-embedding-004`) 或純前端 BM25 + 角色名加權（零額外伺服器成本、純離線可查！），再把 Top-6 命中片段連同「目前進度前的角色表」送進 Gemini 2.5 Flash-Lite 生成回答。

### 4.2 三大殺手級互動場景

1. **反白選取解釋（Highlight to Explain）**
   * 讀者長按／反白任一詞彙或句子，跳出浮動工具列：「問 AI 書僮（防劇透）」「查這個角色」「加入發音字典」。
   * 針對角色名、專有名詞、前文伏筆，僅根據「目前進度以前」的文本給出精簡解釋，不爆雷後續結局。

2. **30 秒前情提要語音播報（Smart Recap on Reopen）**
   * 當讀者距離上次閱讀同一本書超過 24 小時（或主動點擊「前情提要」按鈕）：
   * 抓取最近 2～3 章（嚴格 `<= currentSentenceIndex`）的摘要與關鍵角色狀態，請 Gemini 生成 **150～200 字口語化前情提要**，直接透過當前 TTS 引擎唸出，播完自動銜接續讀原文。
   * 摘要快取於本地 IndexedDB（以 `bookId + chapterIndex + sentenceIndex` 為鍵），不重複消耗額度。

3. **「隨停隨問」全語音閉環（Pause & Ask）**
   * **觸發方式**：點擊播放器麥克風按鈕、快捷鍵，或未來搭配 Media Session／耳機控制觸發。
   * **狀態機流程**：
     ```text
     PLAYING（記住目前 chapterIndex / sentenceIndex）
       └─► 暫停正文 WebAudioPlayer
       └─► LISTENING（瀏覽器 Web Speech Recognition STT，或錄音送 Whisper / Gemini Audio）
       └─► THINKING（播放輕柔提示音 → 防劇透檢索 → Gemini 生成 100 字內口語回答）
       └─► ANSWERING（以旁白聲線即時 TTS 唸出回答，畫面同步顯示對話氣泡，可隨時打斷追問）
       └─► RESUMING（回答結束後停頓 600ms，自動無縫續播原本停住的句子）
     ```

### 4.3 隨進度解鎖人物關係卡（Progressive Character Cards）
* 擴充 Phase 2 的 `BookCharacter`，新增 `firstSeenChapter`、`firstSeenSentence`、`summaryByChapter: Record<number, string>`。
* 角色面板只顯示 `firstSeen <= currentPosition` 的角色與當前進度前的關係描述，避免打開角色清單就被劇透「某人是幕後黑手」。

### 4.4 後端新增端點（Phase 4）
* `POST /api/v1/llm/companion/ask`：接收 `{ question, retrieved_chunks, characters_so_far, mode: 'qa' | 'explain' | 'recap' }`，回傳精簡口語回答（支援串流分句給前端即時 TTS）。
* 納入 Phase 3 的 `usage_ledger`（`feature = 'ai_companion'`）計算額度。

### 4.5 Phase 4 驗收標準（預估工時：7～10 天）
- [ ] 在第 3 章詢問第 10 章才揭曉的劇情反轉，系統明確回答「依目前讀到的進度尚未提及」，0 劇透。
- [ ] 反白任一句子可於 2 秒內跳出防劇透解析。
- [ ] 點擊「前情提要」能於 2 秒內開始語音播報，播完自動接續正文。
- [ ] 「隨停隨問」完整語音閉環（暫停 → 語音提問 → 語音回答 → 自動續讀原文）於桌面 Chrome 與手機瀏覽器驗證通過。
