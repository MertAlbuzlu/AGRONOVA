import { describe, expect, it } from "vitest";
import { loadChats, saveChats, titleOf, upsertChat, type SavedChat } from "./chatStore";
import { cleanAnswer, parseRich } from "../components/RichText";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const chat = (id: string, updated = 1): SavedChat => ({ id, title: id, updated, messages: [{ role: "user", content: "soru" }] });

describe("chat history", () => {
  it("saves and loads chats, newest used first", () => {
    const s = mem();
    let list = upsertChat([], chat("a"));
    list = upsertChat(list, chat("b"));
    list = upsertChat(list, { ...chat("a"), updated: 3 });
    saveChats(list, s);
    expect(loadChats(s).map((c) => c.id)).toEqual(["a", "b"]);
  });
  it("survives corrupt storage", () => {
    expect(loadChats({ getItem: () => "{bozuk" })).toEqual([]);
  });
  it("shortens long titles", () => {
    expect(titleOf("x".repeat(80)).length).toBe(48);
  });
});

describe("rich text", () => {
  it("parses bold, bullets and headings from AI answers", () => {
    const blocks = parseRich("## Başlık\n* **Çeşit:** yerel\n- ikinci\n\nNormal **kalın** metin");
    expect(blocks[0]).toEqual({ kind: "h", parts: [{ text: "Başlık", bold: false }] });
    expect(blocks[1]).toEqual({ kind: "ul", items: [[{ text: "Çeşit:", bold: true }, { text: " yerel", bold: false }], [{ text: "ikinci", bold: false }]] });
    expect(blocks[2]).toEqual({ kind: "p", parts: [{ text: "Normal ", bold: false }, { text: "kalın", bold: true }, { text: " metin", bold: false }] });
  });
  it("drops <br>, other HTML, horizontal rules and table pipes", () => {
    expect(cleanAnswer("Birinci<br>İkinci<br/>Üçüncü")).toBe("Birinci\nİkinci\nÜçüncü");
    expect(cleanAnswer("a\n---\nb\n***")).toBe("a\nb");
    expect(cleanAnswer("| Ürün | Ay |\n|---|---|\n| Fındık | Kasım |")).toBe("Ürün · Ay\nFındık · Kasım");
    expect(cleanAnswer("<b>kalın</b> metin")).toBe("kalın metin");
  });
});
