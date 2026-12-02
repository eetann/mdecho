// 読み込み後にJSで要素を作る。こうして作った要素には行番号が付かないので、
// コメントは親の<div id="chart">(report.htmlの行)に付く。
const sales = [
  { label: "Q1", value: 30 },
  { label: "Q2", value: 50 },
  { label: "Q3", value: 80 },
  { label: "Q4", value: 60 },
];

const chart = document.getElementById("chart");
for (const { label, value } of sales) {
  const bar = document.createElement("div");
  bar.className = "chart-bar";
  bar.style.width = `${value}%`;
  bar.title = `${label}: ${value}`;
  chart.appendChild(bar);
}

// ボタンでカードを出し入れする(表示が変わってもコメントの位置が追従するかの確認用)
const toggle = document.getElementById("toggle-note");
const note = document.getElementById("note");
toggle.addEventListener("click", () => {
  note.hidden = !note.hidden;
});
