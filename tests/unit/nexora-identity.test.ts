import { describe, expect, it } from "vitest";
import { forSpeech, spokenProductName, stripAddress } from "@/lib/assistant/identity";
import { parseIntent } from "@/lib/assistant/intent";
import { parseVoiceCommand } from "@/lib/voice/commands";

describe("NEXORA addressing", () => {
  it.each([
    ["NEXORA, turn on the light", "turn on the light"],
    ["hey Nexora turn on the light", "turn on the light"],
    ["Seven X, turn off the kitchen", "turn off the kitchen"],
    ["seven plus x set the light to 40 percent", "set the light to 40 percent"],
    ["7x light on", "light on"],
    ["SE7ENX allume la lumière", "allume la lumière"],
    ["dis Seven X, éteins la lumière", "éteins la lumière"],
    ["سفن إكس شعل الضو", "شعل الضو"],
    ["يا نيكسورا طفي الضو", "طفي الضو"],
    ["سفن بلس اكس، هل الإضاءة مشغلة؟", "هل الإضاءة مشغلة؟"],
    ["turn on the light, Nexora", "turn on the light"],
    ["is the light on, seven x?", "is the light on"],
  ])("%s", (input, expected) => {
    const r = stripAddress(input);
    expect(r.text).toBe(expected);
    expect(r.addressed).toBe(true);
  });

  it("leaves ordinary requests untouched (seven alone is a number, not a name)", () => {
    expect(stripAddress("set the light to seven percent")).toEqual({ text: "set the light to seven percent", addressed: false });
    expect(stripAddress("x marks the spot")).toEqual({ text: "x marks the spot", addressed: false });
    expect(stripAddress("nexoras").addressed).toBe(false);
  });

  it("never reads the product name as the number 7", () => {
    const intent = parseIntent("Seven X, set the light to 40 percent", "en");
    expect(intent).toMatchObject({ kind: "set_brightness", value: 40 });
    expect(parseIntent("Seven plus X, turn on the light", "en").kind).toBe("turn_on");
    expect(parseIntent("NEXORA, is the light on?", "en").kind).toBe("query_state");
    expect(parseIntent("سفن إكس شعل الضو", "dz").kind).toBe("turn_on");
  });

  it("strict voice commands accept the address too", () => {
    expect(parseVoiceCommand("Seven X light on", "en").command).toBe("on");
    expect(parseVoiceCommand("Nexora, éteins la lumière", "fr").command).toBe("off");
    expect(parseVoiceCommand("seven plus x light off", "en").command).toBe("off");
  });
});

describe("NEXORA pronunciation", () => {
  it("says SE7ENX with the chosen alias and NEXORA as a word", () => {
    expect(forSpeech("Welcome to SE7ENX.", "en", "seven-x")).toBe("Welcome to Seven X.");
    expect(forSpeech("Welcome to SE7ENX.", "en", "seven-plus-x")).toBe("Welcome to Seven plus X.");
    expect(forSpeech("Bonjour, je suis NEXORA, votre assistant SE7ENX.", "fr", "seven-x")).toBe("Bonjour, je suis Nexora, votre assistant Seven X.");
    expect(forSpeech("أنا NEXORA", "ar", "seven-plus-x")).toBe("أنا نِكسورا");
    expect(spokenProductName("seven-plus-x", "dz")).toBe("سِفِن بلس إكس");
  });
});
