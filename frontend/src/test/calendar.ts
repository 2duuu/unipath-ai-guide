/**
 * Reads an iCalendar file (RFC 5545) as strictly as a calendar app may: used by vitest and Playwright.
 * It throws for whatever such an app could refuse or misread.
 */
export interface Property { name: string; params: Record<string, string>; value: string }
export interface Component { name: string; properties: Property[]; components: Component[] }

const must = (holds: unknown, problem: string) => {
  if (!holds) throw new Error(`Not a valid calendar file: ${problem}`);
};

/** The lines as written: they end in CRLF, have at most 75 bytes, and no character is split between two of them. */
export function physicalLines(bytes: Uint8Array): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let at = 0; at < bytes.length; at++) {
    must(bytes[at] !== 10, `a line feed alone at byte ${at}`);
    if (bytes[at] !== 13) continue;
    must(bytes[at + 1] === 10, `a carriage return alone at byte ${at}`);
    must(at - start <= 75, `line ${lines.length + 1} has ${at - start} bytes`);
    // Fails if a character is not complete. A byte order mark stays, so that the first line shows it.
    lines.push(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.slice(start, at)));
    at += 1;
    start = at + 1;
  }
  must(start === bytes.length, "the last line has no end");
  return lines;
}

/** The content lines: a line that starts with a space or a tab continues the one before. */
export function unfold(lines: string[]): string[] {
  const whole: string[] = [];
  for (const line of lines) {
    must(line !== "", "an empty line");
    if (!/^[ \t]/.test(line)) whole.push(line);
    else {
      must(whole.length > 0, "it starts with a continued line");
      whole[whole.length - 1] += line.slice(1);
    }
  }
  return whole;
}

function property(line: string): Property {
  const found = /^([A-Z0-9-]+)((?:;[A-Z0-9-]+=(?:"[^"]*"|[^";:,]*))*):(.*)$/s.exec(line);
  must(found, `the line "${line}"`);
  const [, name, params, value] = found!;
  const pairs = [...params.matchAll(/;([A-Z0-9-]+)=(?:"([^"]*)"|([^;]*))/g)].map(([, key, quoted, plain]) => [key, quoted ?? plain]);
  return { name, params: Object.fromEntries(pairs), value };
}

/** The whole calendar. */
export function readCalendar(bytes: Uint8Array): Component {
  const open: Component[] = [];
  let calendar: Component | null = null;
  for (const line of unfold(physicalLines(bytes))) {
    must(!calendar, "something after its end");
    const each = property(line);
    if (each.name === "BEGIN") open.push({ name: each.value, properties: [], components: [] });
    else if (each.name === "END") {
      const closed = open.pop();
      must(closed?.name === each.value, `END:${each.value}`);
      if (open.length) open[open.length - 1].components.push(closed!);
      else calendar = closed!;
    } else {
      must(open.length > 0, `"${line}" outside`);
      open[open.length - 1].properties.push(each);
    }
  }
  must(calendar?.name === "VCALENDAR", "no complete VCALENDAR");
  return calendar!;
}

export const all = (component: Component, name: string) => component.properties.filter((each) => each.name === name);
/** The only property with this name. */
export function one(component: Component, name: string): Property {
  const found = all(component, name);
  must(found.length === 1, `${found.length} times ${name} in ${component.name}`);
  return found[0];
}
export const parts = (component: Component, name: string) => component.components.filter((each) => each.name === name);

/** A text as the student wrote it. What has to be escaped must be, and nothing else. */
export function textIn(component: Component, name: string): string {
  const { value } = one(component, name);
  must(/^(?:[^\\;,]|\\[\\;,nN])*$/.test(value), `${name} is not escaped: ${value}`);
  return value.replace(/\\(.)/g, (_, character: string) => (/n/i.test(character) ? "\n" : character));
}
