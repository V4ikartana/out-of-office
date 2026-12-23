/**
 * Shows house rules written in simple markdown: "# " and "## " headings, "- " list items, paragraphs.
 * Text only: nothing is parsed as HTML or links, so pasted content can't inject anything.
 */
export function RulesText({ body }: { body: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = (key: string) => {
    if (list.length) {
      blocks.push(
        <ul key={key} className="list-disc pl-5">
          {list.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  body.split("\n").forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith("- ") || t.startsWith("* ")) {
      list.push(t.slice(2));
      return;
    }
    flush(`l${i}`);
    if (!t) return;
    if (t.startsWith("## "))
      blocks.push(
        <h3 key={i} className="mt-3 font-semibold">
          {t.slice(3)}
        </h3>,
      );
    else if (t.startsWith("# "))
      blocks.push(
        <h2 key={i} className="text-lg font-semibold">
          {t.slice(2)}
        </h2>,
      );
    else blocks.push(<p key={i}>{t}</p>);
  });
  flush("end");
  return (
    <div className="flex flex-col gap-1 text-sm leading-relaxed">{blocks}</div>
  );
}
