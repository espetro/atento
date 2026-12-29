/**
 * Writes and signs the iPhone Shortcut (macOS only): node shortcut/build.ts
 * It holds no address and no token. Shortcuts asks for both when it is added.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

type Value = string | number | boolean | readonly Value[] | { readonly [key: string]: Value };
type Token = { readonly [key: string]: Value };

const OUTPUT = "bin/Stash.shortcut";
const id = (n: number): string => `57A54000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const variable = (name: string): Token => ({ Type: "Variable", VariableName: name });
const result = (n: number, name: string): Token => ({
  Type: "ActionOutput",
  OutputUUID: id(n),
  OutputName: name,
});
const now: Token = { Type: "CurrentDate" };
const attach = (value: Token): Value => ({
  Value: value,
  WFSerializationType: "WFTextTokenAttachment",
});

/** Text with values inside. Shortcuts marks each value with U+FFFC and lists it by position. */
const text = (...parts: readonly (string | Token)[]): Value => {
  let string = "";
  const attachments: Record<string, Value> = {};
  for (const part of parts) {
    if (typeof part !== "string") attachments[`{${string.length}, 1}`] = part;
    string += typeof part === "string" ? part : "\uFFFC";
  }
  return {
    Value: { string, attachmentsByRange: attachments },
    WFSerializationType: "WFTextTokenString",
  };
};

const action = (name: string, parameters: { readonly [key: string]: Value } = {}): Value => ({
  WFWorkflowActionIdentifier: `is.workflow.actions.${name}`,
  WFWorkflowActionParameters: parameters,
});

/** `test`: 8 "begins with" and 99 "contains" need `value`; 100 "has any value", 101 "has none". */
const when = (group: number, input: Token, test: 8 | 99 | 100 | 101, value?: string): Value =>
  action("conditional", {
    GroupingIdentifier: id(group),
    WFControlFlowMode: 0,
    WFCondition: test,
    WFInput: { Type: "Variable", Variable: attach(input) },
    ...(value === undefined ? {} : { WFConditionalActionString: value }),
  });
const otherwise = (group: number): Value =>
  action("conditional", { GroupingIdentifier: id(group), WFControlFlowMode: 1 });
const endWhen = (group: number): Value =>
  action("conditional", { GroupingIdentifier: id(group), WFControlFlowMode: 2 });

/** Shortcuts looks up "Always Allow" by action id and logs an error for an action without one. */
let lastOwnId = 900;
const ownId = (): string => id(++lastOwnId);

/** Global, so waiting links outlive this Shortcut being replaced. Needs iOS 27. */
const queue = { WFStoredContentKey: "stash-queue", WFStoredContentGlobalValue: true };
const readQueue = (n: number): Value => action("getstoredcontent", { UUID: id(n), ...queue });
/** The input must be a text field holding exactly one value, or it imports as empty. */
const writeQueue = (from: Token): Value =>
  action("setstoredcontent", { UUID: ownId(), WFInput: text(from), ...queue });

const notify = (...body: readonly (string | Token)[]): Value =>
  action("notification", {
    UUID: ownId(),
    WFNotificationActionTitle: "Stash",
    WFNotificationActionBody: text(...body),
    WFNotificationActionSound: false,
  });

const withoutSpaces = (n: number, from: Token): Value =>
  action("text.replace", {
    UUID: id(n),
    WFInput: text(from),
    WFReplaceTextFind: "\\s+",
    WFReplaceTextReplace: "",
    WFReplaceTextRegularExpression: true,
  });

const TITLE = "Links waiting to be sent:\n";

const actions: readonly Value[] = [
  action("gettext", { UUID: id(1), WFTextActionText: "" }),
  action("gettext", { UUID: id(2), WFTextActionText: "" }),
  // A pasted line break in the token makes iOS drop the whole Authorization header, with no error.
  withoutSpaces(19, result(1, "Text")),
  withoutSpaces(20, result(2, "Text")),

  // The queue is text: this first line, then one line per waiting link. It is never stored empty.
  readQueue(3),
  when(100, result(3, "Stored Content"), 101),
  action("gettext", { UUID: id(4), WFTextActionText: TITLE }),
  writeQueue(result(4, "Text")),
  endWhen(100),

  // Every shared link is stored first, as the exact request to send.
  // This input is a text field. Given a bare attachment it finds no links and reports no error.
  action("detect.link", { UUID: id(5), WFInput: text({ Type: "ExtensionInput" }) }),
  action("repeat.each", {
    GroupingIdentifier: id(101),
    WFControlFlowMode: 0,
    WFInput: attach(result(5, "URLs")),
  }),
  action("gettext", { UUID: id(6), WFTextActionText: text(variable("Repeat Item")) }),
  when(102, result(6, "Text"), 8, "http"),
  action("format.date", {
    UUID: id(7),
    WFDate: text(now),
    WFDateFormatStyle: "Custom",
    WFDateFormat: "yyyy-MM-dd'T'HH:mm:ssZZZZZ",
  }),
  action("format.date", {
    UUID: id(8),
    WFDate: text(now),
    WFDateFormatStyle: "Custom",
    WFDateFormat: "yyyyMMddHHmmssSSS",
  }),
  action("number.random", {
    UUID: id(9),
    WFRandomNumberMinimum: "100000000",
    WFRandomNumberMaximum: "999999999",
  }),
  readQueue(10),
  action("gettext", {
    UUID: id(11),
    WFTextActionText: text(
      result(10, "Stored Content"),
      '{"id":"',
      result(8, "Formatted Date"),
      "-",
      result(9, "Random Number"),
      '","url":"',
      result(6, "Text"),
      '","savedAt":"',
      result(7, "Formatted Date"),
      '"}\n',
    ),
  }),
  writeQueue(result(11, "Text")),
  otherwise(102),
  notify("Not saved, this is not a web link: ", result(6, "Text")),
  endWhen(102),
  action("repeat.each", { GroupingIdentifier: id(101), WFControlFlowMode: 2 }),

  // Sends the whole queue in one request. If that fails the run stops here, links still stored.
  readQueue(12),
  action("gettext", { UUID: id(14), WFTextActionText: text(result(12, "Stored Content")) }),
  when(104, result(14, "Text"), 99, "{"),
  action("downloadurl", {
    UUID: id(15),
    WFURL: text(result(19, "Updated Text"), "/v1/queue"),
    ShowHeaders: true,
    WFHTTPMethod: "POST",
    WFHTTPHeaders: {
      Value: {
        WFDictionaryFieldValueItems: [
          {
            WFItemType: 0,
            WFKey: text("Authorization"),
            WFValue: text("Bearer ", result(20, "Updated Text")),
          },
        ],
      },
      WFSerializationType: "WFDictionaryFieldValue",
    },
    WFHTTPBodyType: "File",
    WFRequestVariable: attach(result(14, "Text")),
  }),
  action("gettext", { UUID: id(21), WFTextActionText: text(result(15, "Contents of URL")) }),
  when(105, result(21, "Text"), 99, '"saved"'),
  action("getvalueforkey", {
    UUID: id(16),
    WFInput: attach(result(15, "Contents of URL")),
    WFDictionaryKey: "refused",
  }),
  // What is left: links added by another run meanwhile, and links the hub handed back.
  readQueue(17),
  action("text.replace", {
    UUID: id(18),
    WFInput: text(result(17, "Stored Content")),
    WFReplaceTextFind: text(result(14, "Text")),
    WFReplaceTextReplace: "",
    WFReplaceTextRegularExpression: false,
    WFReplaceTextCaseSensitive: true,
  }),
  action("gettext", {
    UUID: id(22),
    WFTextActionText: text(result(18, "Updated Text"), result(16, "Dictionary Value")),
  }),
  when(106, result(22, "Text"), 99, "{"),
  action("gettext", { UUID: id(23), WFTextActionText: text(TITLE, result(22, "Text")) }),
  writeQueue(result(23, "Text")),
  otherwise(106),
  // Stored text remembers which apps it came from and how many items, even once they are removed.
  // New text resets that count. Shortcuts still asks on every save, so this is not the whole cause.
  action("gettext", { UUID: id(24), WFTextActionText: TITLE }),
  writeQueue(result(24, "Text")),
  endWhen(106),
  when(107, result(16, "Dictionary Value"), 100),
  notify("The hub refused some links. They are still waiting here."),
  otherwise(107),
  notify("Saved"),
  endWhen(107),
  otherwise(105),
  notify("Not saved yet. The hub did not answer properly, so your links are still waiting here."),
  endWhen(105),
  endWhen(104),
  action("nothing"),
];

const question = (index: number, ask: string): Value => ({
  ActionIndex: index,
  Category: "Parameter",
  ParameterKey: "WFTextActionText",
  Text: ask,
  DefaultValue: "",
});

const workflow: Value = {
  WFWorkflowClientVersion: "2607.1.3",
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: "900",
  WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: 59771 },
  WFWorkflowTypes: ["ActionExtension"],
  WFWorkflowInputContentItemClasses: [
    "WFURLContentItem",
    "WFSafariWebPageContentItem",
    "WFStringContentItem",
    "WFRichTextContentItem",
  ],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasOutputFallback: false,
  WFWorkflowHasShortcutInputVariables: true,
  WFWorkflowImportQuestions: [
    question(0, "Hub address, without a slash at the end"),
    question(1, "Access token"),
  ],
  WFWorkflowActions: actions,
};

const escape = (raw: string): string =>
  raw.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const xml = (value: Value): string => {
  if (typeof value === "string") return `<string>${escape(value)}</string>`;
  if (typeof value === "number") return `<integer>${value}</integer>`;
  if (typeof value === "boolean") return value ? "<true/>" : "<false/>";
  if (Array.isArray(value))
    return `<array>${value.map((item: Value) => xml(item)).join("")}</array>`;
  return `<dict>${Object.entries(value)
    .map(([key, item]) => `<key>${escape(key)}</key>${xml(item)}`)
    .join("")}</dict>`;
};

mkdirSync("bin", { recursive: true });
const unsigned = "bin/Stash.unsigned.shortcut";
writeFileSync(
  unsigned,
  `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${xml(workflow)}</plist>`,
);
for (const [command, ...args] of [
  ["plutil", "-convert", "binary1", unsigned],
  ["shortcuts", "sign", "--input", unsigned, "--output", OUTPUT],
] as const) {
  const done = spawnSync(command, args, { encoding: "utf8" });
  if (done.status !== 0) {
    console.error(`${command} failed: ${done.stderr}`);
    process.exit(1);
  }
}
console.log(`Wrote ${OUTPUT}`);
