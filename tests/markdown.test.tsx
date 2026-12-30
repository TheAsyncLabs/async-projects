import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Markdown } from "@/components/markdown";
import { safePath } from "@/lib/format";

const render = (markdown: string) =>
  renderToStaticMarkup(
    <Markdown handles={["sam"]} projectKeys={["WEB"]}>
      {markdown}
    </Markdown>,
  );

test("nothing in a comment can run code or load outside content", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '<iframe src="https://example.com"></iframe>',
    "[x](javascript:alert(1))",
    "[x](JaVaScRiPt:alert(1))",
    "[x](data:text/html,<script>alert(1)</script>)",
    "![x](https://example.com/pixel.png)",
    "![x](/api/attachments/../auth/signout)",
    '<a href="javascript:alert(1)" onclick="alert(1)">x</a>',
    "<style>*{display:none}</style>",
  ];
  for (const attack of attacks) {
    const html = render(attack);
    expect(html).not.toMatch(/<(script|img|iframe|style)|<[^>]+\son\w+=|href="\s*(javascript|data):/i);
  }
});

test("mentions and issue refs are linked, except inside code, links and other words", () => {
  const html = render("@sam see web-3, `WEB-4`, [WEB-5](https://example.com), NOPE-6, me@sam.dev and @ghost");
  expect(html).toMatch(/<span[^>]*>@sam<\/span>/);
  expect(html).toContain('href="/issues/WEB-3"');
  expect(html).not.toMatch(/issues\/(WEB-4|WEB-5|NOPE-6)/);
  expect(html.match(/<span/g)).toHaveLength(1);
  expect(render("![shot](/api/attachments/abc-1)")).toContain('src="/api/attachments/abc-1"');
});

test("the page to return to after signing in must be in this app", () => {
  expect(safePath("/p/WEB?x=1")).toBe("/p/WEB?x=1");
  for (const bad of ["https://example.com", "//example.com", "/\\example.com", "javascript:alert(1)", "", null, "/a\\b"])
    expect(safePath(bad)).toBe("/");
});
