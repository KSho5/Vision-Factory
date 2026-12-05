const line = new URLSearchParams(location.search).get("line");
if (line === "image" || line === "motion") {
  document.body.replaceChildren(
    document
      .querySelector<HTMLTemplateElement>("#lab-ui")!
      .content.cloneNode(true),
  );
  void import("./main");
} else
  void import("./yard").catch((e) => {
    document.body.textContent = `工場を起動できません。WebGL 2 対応ブラウザで再読込してください。${e}`;
  });
