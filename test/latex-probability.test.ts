import test from "node:test";
import assert from "node:assert/strict";
import { richAnswerParts } from "../src/rendering/rich-answer.js";

const source = String.raw`## д) Вероятность

Нужно найти:
\[
P\left(0<\xi<\frac{\ln2}{2},\
0<\eta<\frac{\ln2}{3}\right).
\]

В силу независимости это произведение двух вероятностей:
\[
P=P\left(0<\xi<\frac{\ln2}{2}\right)
P\left(0<\eta<\frac{\ln2}{3}\right).
\]

Первая:
\[
P\left(0<\xi<\frac{\ln2}{2}\right)
=1-e^{-2\cdot\frac{\ln2}{2}}
=1-e^{-\ln2}
=\frac12.
\]

Вторая:
\[
P\left(0<\eta<\frac{\ln2}{3}\right)
=1-e^{-3\cdot\frac{\ln2}{3}}
=\frac12.
\]

Таким образом:
\[
\boxed{P=\frac12\cdot\frac12=\frac14.}
\]`;

test("complete probability derivation normalizes all five formulas", () => {
  const output = richAnswerParts(source)
    .map((p) => p.markdown)
    .join("");
  assert.equal((output.match(/\$\$/g) ?? []).length, 10);
  assert.ok(!output.includes("\\["));
  assert.ok(!output.includes("\\]"));
  assert.ok(!output.includes("\\boxed"));
  assert.ok(!output.includes("<"));
  assert.ok(!output.includes("\\\n"));
  assert.ok(output.includes("},\\ 0"));
  assert.ok(output.includes(String.raw`{P=\frac12\cdot\frac12=\frac14.}`));
  assert.ok(output.includes(String.raw`\left(0\lt \xi\lt \frac{\ln2}{2}`));
});

test("many multiline formulas do not exhaust math scanning budget", () => {
  const formula = "\\[\n" + "x+\n".repeat(40) + "1\n\\]\n";
  const output = richAnswerParts(formula.repeat(12))
    .map((p) => p.markdown)
    .join("");
  assert.equal((output.match(/\$\$/g) ?? []).length, 24);
  assert.ok(!output.includes("\\["));
});
