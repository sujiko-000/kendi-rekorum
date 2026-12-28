const canvas = document.getElementById("editorCanvas");
const ctx = canvas.getContext("2d");

const imageInput = document.getElementById("imageInput");
const placeholder = document.getElementById("placeholder");

const brushSize = document.getElementById("brushSize");
const blurStrength = document.getElementById("blurStrength");
const irregularity = document.getElementById("irregularity");

const brushValue = document.getElementById("brushValue");
const blurValue = document.getElementById("blurValue");
const irregularValue = document.getElementById("irregularValue");

const undoButton = document.getElementById("undoButton");
const resetButton = document.getElementById("resetButton");
const saveButton = document.getElementById("saveButton");

let originalImage = null;

// 色をサンプリングするための元画像データ用キャンバス
const sourceCanvas = document.createElement("canvas");
const sourceCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });

// ブラシの描画だけを記録するレイヤー（Undoや再描画用）
const paintCanvas = document.createElement("canvas");
const paintCtx = paintCanvas.getContext("2d");

let isDrawing = false;
let lastPoint = null;
let lastAngle = -Math.PI / 6; // デフォルトの筆の角度（少し斜め）

let history = [];
const MAX_HISTORY = 15;

const eraserButton = document.getElementById("eraserButton");

let currentTool = "brush";



// ツール切り替え
eraserButton.addEventListener("click", () => {

  currentTool =
    currentTool === "brush" ? "eraser" : "brush";

  eraserButton.textContent =
    currentTool === "eraser"
      ? "ブラシに戻す"
      : "消しゴム";

  eraserButton.classList.toggle(
    "active",
    currentTool === "eraser"
  );
});

// 画像読み込み
imageInput.addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    alert("画像ファイルを選択してください。");
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      originalImage = img;

      const w = img.naturalWidth;
      const h = img.naturalHeight;

      canvas.width = w;
      canvas.height = h;
      sourceCanvas.width = w;
      sourceCanvas.height = h;
      paintCanvas.width = w;
      paintCanvas.height = h;

      // 元画像をサンプリング用キャンバスに保持
      sourceCtx.clearRect(0, 0, w, h);
      sourceCtx.drawImage(img, 0, 0, w, h);

      // ペイントレイヤーをクリア
      paintCtx.clearRect(0, 0, w, h);
      history = [];

      placeholder.style.display = "none";
      canvas.style.display = "block";

      render();
      updateButtons();
    };
    img.onerror = () => alert("画像を読み込めませんでした。");
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

// 画面への合成表示
function render() {
  if (!originalImage) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(originalImage, 0, 0, canvas.width, canvas.height);
  ctx.drawImage(paintCanvas, 0, 0);
}

// スライダー表示更新
function updateValues() {
  brushValue.textContent = `${brushSize.value} px`;
  blurValue.textContent = blurStrength.value;
  irregularValue.textContent = irregularity.value;
}

brushSize.addEventListener("input", updateValues);
blurStrength.addEventListener("input", updateValues);
irregularity.addEventListener("input", updateValues);
updateValues();

// 座標変換
function getPosition(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * canvas.width) / rect.width,
    y: ((event.clientY - rect.top) * canvas.height) / rect.height,
  };
}

// 指定座標の周辺の色を平均化して取得（ぼかし強度＝色の混ざり具合）
function sampleBlendedColor(x, y, radius) {
  const blendFactor = Number(blurStrength.value) / 100;
  // ぼかし強度が高いほど、広い範囲から色を混ぜて拾う（ディテールが消える）
  const sampleSpread = radius * (0.2 + blendFactor * 1.4);

  const offsets = [
    [0, 0],
    [-sampleSpread, 0],
    [sampleSpread, 0],
    [0, -sampleSpread],
    [0, sampleSpread],
    [-sampleSpread * 0.7, -sampleSpread * 0.7],
    [sampleSpread * 0.7, sampleSpread * 0.7],
  ];

  let r = 0, g = 0, b = 0, count = 0;

  for (const [ox, oy] of offsets) {
    const sx = Math.min(sourceCanvas.width - 1, Math.max(0, Math.round(x + ox)));
    const sy = Math.min(sourceCanvas.height - 1, Math.max(0, Math.round(y + oy)));
    const pixel = sourceCtx.getImageData(sx, sy, 1, 1).data;
    r += pixel[0];
    g += pixel[1];
    b += pixel[2];
    count++;
  }

  return {
    r: Math.round(r / count),
    g: Math.round(g / count),
    b: Math.round(b / count),
  };
}

// 理想の「ドライブラシの毛束」を1スタンプ描画する
function drawDryBrushDab(x, y, radius, angle) {
  const roughness = Number(irregularity.value) / 100;
  const baseColor = sampleBlendedColor(x, y, radius);

  paintCtx.save();
  paintCtx.translate(x, y);
  // 筆の向きに少しランダムな揺らぎを与える
  paintCtx.rotate(angle + (Math.random() - 0.5) * 0.15);

  // 毛束の本数（不規則さが高いほど毛先がバラける）
  const bristleCount = Math.floor(28 + radius * 0.6);
  const brushWidth = radius * 1.8;  // 筆の太さ
  const strokeLength = radius * (1.2 + roughness * 0.8); // 毛先の長さ

  for (let i = 0; i < bristleCount; i++) {
    // 筆の幅方向の位置（端に行くほど少し疎らにする）
    const t = (Math.random() - 0.5) * 2; // -1 〜 1
    const py = t * (brushWidth / 2);

    // 端の毛ほど長さや開始位置をガタガタにする（理想画像のギザギザ感の再現）
    const edgeFactor = Math.abs(t);
    const jitterX = (Math.random() - 0.5) * strokeLength * (0.25 + roughness * 0.55);
    const len = strokeLength * (0.45 + Math.random() * 0.75) * (1 - edgeFactor * 0.3 * roughness);
    const thickness = Math.max(1.2, (radius / 18) * (0.5 + Math.random() * 1.1));

    // 毛ごとにわずかに明暗を変えて油絵の具の立体感を出す
    const shade = (Math.random() - 0.5) * 24;
    const r = Math.min(255, Math.max(0, baseColor.r + shade));
    const g = Math.min(255, Math.max(0, baseColor.g + shade));
    const b = Math.min(255, Math.max(0, baseColor.b + shade));

    // かすれ具合（中央は濃く、輪郭はかすれる）
    const alpha = (0.45 + Math.random() * 0.5) * (1 - edgeFactor * 0.45 * roughness);

    paintCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha})`;
    paintCtx.fillRect(-len / 2 + jitterX, py - thickness / 2, len, thickness);
  }

  paintCtx.restore();
}

// 線の補間（筆の進行方向を計算して角度に反映）
function drawLine(from, to) {
  const rect = canvas.getBoundingClientRect();
  const radius = (Number(brushSize.value) * (canvas.width / rect.width)) / 2;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);

  // 動いた方向から筆の角度を滑らかに追従させる
  if (distance > 1) {
    const targetAngle = Math.atan2(dy, dx);
    lastAngle = targetAngle;
  }

  // スタンプの間隔（詰めすぎず、筋が残る間隔）
  const stepSize = Math.max(2, radius * 0.22);
  const steps = Math.max(1, Math.ceil(distance / stepSize));

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from.x + dx * t;
    const y = from.y + dy * t;
    drawDryBrushDab(x, y, radius, lastAngle);
  }
}


function eraseLine(from, to) {

  const rect = canvas.getBoundingClientRect();

  const radius =
    (Number(brushSize.value) *
    (canvas.width / rect.width)) / 2;

  const dx = to.x - from.x;
  const dy = to.y - from.y;

  const distance = Math.hypot(dx, dy);

  const stepSize = Math.max(2, radius * 0.2);

  const steps = Math.max(
    1,
    Math.ceil(distance / stepSize)
  );

  paintCtx.save();

  // 描画レイヤーの部分的な消去
  paintCtx.globalCompositeOperation = "destination-out";

  paintCtx.fillStyle = "rgba(0,0,0,1)";

  for (let i = 0; i <= steps; i++) {

    const t = i / steps;

    const x = from.x + dx * t;
    const y = from.y + dy * t;

    paintCtx.beginPath();

    paintCtx.arc(
      x,
      y,
      radius,
      0,
      Math.PI * 2
    );

    paintCtx.fill();
  }

  paintCtx.restore();
}


// Undo履歴保存
function saveHistory() {
  if (!paintCanvas.width) return;
  const snapshot = paintCtx.getImageData(0, 0, paintCanvas.width, paintCanvas.height);
  history.push(snapshot);
  if (history.length > MAX_HISTORY) {
    history.shift();
  }
  updateButtons();
}

function updateButtons() {
  undoButton.disabled = history.length === 0;
  resetButton.disabled = !originalImage;
  saveButton.disabled = !originalImage;
}

// 描画開始
canvas.addEventListener("pointerdown", (event) => {

  if (!originalImage) return;

  event.preventDefault();

  isDrawing = true;

  // Undo用履歴
  saveHistory();

  canvas.setPointerCapture(event.pointerId);

  lastPoint = getPosition(event);

  const rect = canvas.getBoundingClientRect();

  const radius =
    (Number(brushSize.value) *
    (canvas.width / rect.width)) / 2;

  if (currentTool === "eraser") {

    eraseLine(lastPoint, lastPoint);

  } else {

    drawDryBrushDab(
      lastPoint.x,
      lastPoint.y,
      radius,
      lastAngle
    );
  }

  render();
});

// 描画中
canvas.addEventListener("pointermove", (event) => {

  if (!isDrawing || !lastPoint) return;

  event.preventDefault();

  const currentPoint = getPosition(event);

  if (currentTool === "eraser") {

    eraseLine(lastPoint, currentPoint);

  } else {

    drawLine(lastPoint, currentPoint);

  }

  lastPoint = currentPoint;

  render();
});

// 描画終了
function stopDrawing() {
  isDrawing = false;
  lastPoint = null;
}

canvas.addEventListener("pointerup", stopDrawing);
canvas.addEventListener("pointercancel", stopDrawing);
canvas.addEventListener("lostpointercapture", stopDrawing);

// 元に戻す
undoButton.addEventListener("click", () => {
  if (history.length === 0) return;
  const previous = history.pop();
  paintCtx.putImageData(previous, 0, 0);
  render();
  updateButtons();
});

// 全消去
resetButton.addEventListener("click", () => {
  if (!originalImage) return;
  if (!confirm("モザイクをすべて消去しますか？")) return;

  saveHistory();
  paintCtx.clearRect(0, 0, paintCanvas.width, paintCanvas.height);
  render();
  updateButtons();
});

// 画像保存
saveButton.addEventListener("click", () => {
  if (!originalImage) return;
  render();

  canvas.toBlob((blob) => {
    if (!blob) {
      alert("画像を保存できませんでした。");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "my-mosaic.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, "image/png");
});

updateButtons();