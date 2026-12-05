const line = new URLSearchParams(location.search).get("line");
void (
  line === "image" || line === "motion" ? import("./main") : import("./yard")
).catch((e) => {
  document.body.textContent = `工場を起動できません。WebGL 2 対応ブラウザで再読込してください。${e}`;
});
