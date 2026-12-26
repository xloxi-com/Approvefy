import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Link } from "@tiptap/extension-link";
import { TextStyle, Color } from "@tiptap/extension-text-style";
import { TextAlign } from "@tiptap/extension-text-align";
import { Image } from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { normalizeEditorContentOutput } from "../lib/email-v2/effective-content";
import {
  isSafeMerchantHref,
  isSafeMerchantImageSrc,
  sanitizeMerchantHtml,
  validateMerchantHtmlSource,
} from "../lib/email-v2/sanitize";

export type RichTextEditorHandle = {
  insertText: (text: string) => void;
  focus: () => void;
};

export type RichTextVariableOption = {
  token: string;
  label: string;
  description?: string;
};

export type RichTextEditorProps = {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: number;
  label?: string;
  helpText?: ReactNode;
  disabled?: boolean;
  id?: string;
  /** Dynamic content / notification variables for the toolbar menu. */
  variables?: RichTextVariableOption[];
  insertVariableLabel?: string;
  /** Compact breakpoint for overflow menu (notification column ~475px). */
  compactBreakpoint?: number;
};

const BLOCK_OPTIONS = [
  { value: "paragraph", label: "Paragraph" },
  { value: "heading:1", label: "Heading 1" },
  { value: "heading:2", label: "Heading 2" },
  { value: "heading:3", label: "Heading 3" },
] as const;

type BlockValue = (typeof BLOCK_OPTIONS)[number]["value"];

const COLOR_SWATCHES = [
  "#000000",
  "#4a4a4a",
  "#6d7175",
  "#8c9196",
  "#d72c0d",
  "#b98900",
  "#068045",
  "#2c6ecb",
  "#5c6ac4",
  "#9c6ade",
];

function normalizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/\{\{|\(\(|\[\[/.test(trimmed) || (trimmed.startsWith("/") && !trimmed.startsWith("//"))) {
    return isSafeMerchantHref(trimmed) ? trimmed : null;
  }
  const withScheme = /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isSafeMerchantHref(withScheme) ? withScheme : null;
}

/** Convert plain text or legacy HTML into Tiptap-friendly HTML without inventing formatting. */
export function toEditorHtml(raw: string): string {
  const t = (raw ?? "").trim();
  if (!t) return "<p></p>";
  if (/<\s*[a-z]/i.test(t)) return t;
  const escaped = t
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  return escaped
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Official Polaris icon names; cast at call sites because JSX IconType lags IconType$1. */
type PolarIcon = string;

function Tip({
  id,
  label,
  icon,
  pressed,
  disabled,
  onClick,
  commandFor,
  command,
  children,
}: {
  id: string;
  label: string;
  icon?: PolarIcon;
  pressed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  commandFor?: string;
  command?: "--toggle" | "--show" | "--hide" | "--auto";
  children?: ReactNode;
}) {
  return (
    <>
      <s-tooltip id={id}>{label}</s-tooltip>
      <s-button
        type="button"
        variant={pressed ? "secondary" : "tertiary"}
        icon={icon as never}
        disabled={disabled}
        accessibilityLabel={label}
        interestFor={id}
        commandFor={commandFor}
        command={command}
        onClick={onClick}
      >
        {children}
      </s-button>
    </>
  );
}

function Sep() {
  return <s-divider direction="block" />;
}

function RichTextEditorInner(
  {
    value,
    onChange,
    placeholder = "Write your message…",
    minHeight = 160,
    label = "Message",
    helpText,
    disabled = false,
    id,
    variables = [],
    insertVariableLabel = "Insert variable",
    compactBreakpoint = 520,
  }: RichTextEditorProps,
  ref: React.ForwardedRef<RichTextEditorHandle>,
) {
  const reactId = useId();
  const baseId = id || `rte-${reactId.replace(/:/g, "")}`;
  const toolbarRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const isInternal = useRef(false);
  const lastEmitted = useRef(toEditorHtml(value));
  const [compact, setCompact] = useState(true);
  const [sourceMode, setSourceMode] = useState(false);
  const [sourceValue, setSourceValue] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [linkUrl, setLinkUrl] = useState("https://");
  const [imageUrl, setImageUrl] = useState("https://");
  const [imageAlt, setImageAlt] = useState("");
  const [customColor, setCustomColor] = useState("#000000");
  const [block, setBlock] = useState<BlockValue>("paragraph");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [canSink, setCanSink] = useState(false);
  const [canLift, setCanLift] = useState(false);
  const [active, setActive] = useState({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    bulletList: false,
    orderedList: false,
    link: false,
    align: "left" as "left" | "center" | "right" | "justify",
  });

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        code: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        link: false,
      }),
      TextStyle,
      Color,
      TextAlign.configure({
        types: ["heading", "paragraph"],
        alignments: ["left", "center", "right", "justify"],
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
        isAllowedUri: (url) => isSafeMerchantHref(url),
      }),
      Image.configure({
        allowBase64: false,
        inline: false,
        HTMLAttributes: {
          style: "max-width:100%;height:auto;border:0;outline:none;text-decoration:none;",
        },
      }),
      TableKit.configure({
        table: { resizable: false, HTMLAttributes: { style: "border-collapse:collapse;width:100%;" } },
      }),
    ],
    [],
  );

  const syncToolbar = useCallback((ed: Editor) => {
    let nextBlock: BlockValue = "paragraph";
    if (ed.isActive("heading", { level: 1 })) nextBlock = "heading:1";
    else if (ed.isActive("heading", { level: 2 })) nextBlock = "heading:2";
    else if (ed.isActive("heading", { level: 3 })) nextBlock = "heading:3";
    setBlock(nextBlock);
    setCanUndo(ed.can().undo());
    setCanRedo(ed.can().redo());
    setCanSink(ed.can().sinkListItem("listItem"));
    setCanLift(ed.can().liftListItem("listItem"));
    let align: "left" | "center" | "right" | "justify" = "left";
    if (ed.isActive({ textAlign: "center" })) align = "center";
    else if (ed.isActive({ textAlign: "right" })) align = "right";
    else if (ed.isActive({ textAlign: "justify" })) align = "justify";
    setActive({
      bold: ed.isActive("bold"),
      italic: ed.isActive("italic"),
      underline: ed.isActive("underline"),
      strike: ed.isActive("strike"),
      bulletList: ed.isActive("bulletList"),
      orderedList: ed.isActive("orderedList"),
      link: ed.isActive("link"),
      align,
    });
  }, []);

  const editor = useEditor({
    extensions,
    content: toEditorHtml(value),
    editable: !disabled && !sourceMode,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: "approvefy-rte__content",
        "aria-label": label,
        "data-placeholder": placeholder,
      },
      handleKeyDown: (_view, event) => {
        const ed = editorRef.current;
        if (!ed) return false;
        const mod = event.metaKey || event.ctrlKey;
        if (!mod || event.altKey) return false;
        const key = event.key.toLowerCase();
        if (key === "z" && !event.shiftKey) {
          ed.chain().focus().undo().run();
          return true;
        }
        if ((key === "z" && event.shiftKey) || key === "y") {
          ed.chain().focus().redo().run();
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
    },
    onDestroy: () => {
      editorRef.current = null;
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      const normalized = normalizeEditorContentOutput(html);
      lastEmitted.current = normalized ? html : "<p></p>";
      isInternal.current = true;
      onChange(normalized);
      syncToolbar(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => syncToolbar(ed),
    onTransaction: ({ editor: ed }) => syncToolbar(ed),
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled && !sourceMode);
  }, [disabled, editor, sourceMode]);

  useEffect(() => {
    if (!editor || sourceMode) return;
    if (isInternal.current) {
      isInternal.current = false;
      return;
    }
    const next = toEditorHtml(value);
    if (next === lastEmitted.current) return;
    if (editor.isFocused) return;
    lastEmitted.current = next;
    editor.commands.setContent(next, { emitUpdate: false });
    syncToolbar(editor);
  }, [editor, value, syncToolbar, sourceMode]);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? el.clientWidth;
      setCompact(width < compactBreakpoint);
    });
    ro.observe(el);
    setCompact(el.clientWidth < compactBreakpoint);
    return () => ro.disconnect();
  }, [compactBreakpoint]);

  useImperativeHandle(
    ref,
    () => ({
      insertText: (text: string) => {
        if (!editor || disabled || sourceMode) {
          if (sourceMode) {
            setSourceValue((prev) => `${prev}${text}`);
          }
          return;
        }
        editor.chain().focus().insertContent(text).run();
      },
      focus: () => {
        if (sourceMode) return;
        editor?.chain().focus().run();
      },
    }),
    [disabled, editor, sourceMode],
  );

  const emitHtml = useCallback(
    (html: string) => {
      const normalized = html === "<p></p>" ? "" : html;
      lastEmitted.current = html || "<p></p>";
      isInternal.current = true;
      onChange(normalized);
    },
    [onChange],
  );

  const setBlockFormat = useCallback(
    (next: BlockValue) => {
      if (!editor || disabled || sourceMode) return;
      const chain = editor.chain().focus();
      if (next === "paragraph") chain.setParagraph().run();
      else chain.setHeading({ level: Number(next.split(":")[1]) as 1 | 2 | 3 }).run();
      setBlock(next);
    },
    [disabled, editor, sourceMode],
  );

  const applyColor = useCallback(
    (color: string) => {
      if (!editor || disabled || sourceMode) return;
      if (!/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(color)) return;
      editor.chain().focus().setColor(color).run();
      setCustomColor(color);
    },
    [disabled, editor, sourceMode],
  );

  const applyLink = useCallback(() => {
    if (!editor || disabled || sourceMode) return;
    const href = normalizeHref(linkUrl);
    if (!href) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  }, [disabled, editor, linkUrl, sourceMode]);

  const removeLink = useCallback(() => {
    if (!editor || disabled || sourceMode) return;
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    setLinkUrl("https://");
  }, [disabled, editor, sourceMode]);

  const applyImage = useCallback(() => {
    if (!editor || disabled || sourceMode) return;
    const src = imageUrl.trim();
    if (!isSafeMerchantImageSrc(src)) return;
    editor
      .chain()
      .focus()
      .setImage({ src, alt: imageAlt.trim() || "Image" })
      .run();
    setImageUrl("https://");
    setImageAlt("");
  }, [disabled, editor, imageAlt, imageUrl, sourceMode]);

  const insertTable = useCallback(() => {
    if (!editor || disabled || sourceMode) return;
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }, [disabled, editor, sourceMode]);

  const clearFormatting = useCallback(() => {
    if (!editor || disabled || sourceMode) return;
    editor.chain().focus().unsetAllMarks().clearNodes().run();
  }, [disabled, editor, sourceMode]);

  const enterSourceMode = useCallback(() => {
    if (!editor || disabled) return;
    const html = editor.getHTML();
    setSourceValue(html === "<p></p>" ? "" : html);
    setSourceError(null);
    setSourceMode(true);
  }, [disabled, editor]);

  const exitSourceMode = useCallback(() => {
    if (!editor || disabled) return;
    const result = validateMerchantHtmlSource(sourceValue, lastEmitted.current);
    if (!result.ok) {
      setSourceError(result.error);
      return;
    }
    const safe = result.html ? sanitizeMerchantHtml(result.html) : "";
    const content = safe || "<p></p>";
    editor.commands.setContent(content, { emitUpdate: false });
    emitHtml(safe);
    setSourceError(null);
    setSourceMode(false);
    syncToolbar(editor);
  }, [disabled, editor, emitHtml, sourceValue, syncToolbar]);

  const toggleSource = useCallback(() => {
    if (sourceMode) exitSourceMode();
    else enterSourceMode();
  }, [enterSourceMode, exitSourceMode, sourceMode]);

  const blockLabel = BLOCK_OPTIONS.find((option) => option.value === block)?.label ?? "Paragraph";
  const alignIcon: PolarIcon =
    active.align === "center"
      ? "text-align-center"
      : active.align === "right"
        ? "text-align-right"
        : "text-align-left";

  const variableMenu = variables.length ? (
    <>
      <Tip
        id={`${baseId}-vars-tip`}
        label={insertVariableLabel}
        icon="hashtag"
        disabled={disabled}
        commandFor={`${baseId}-vars`}
      />
      <s-menu id={`${baseId}-vars`} accessibilityLabel={insertVariableLabel}>
        {variables.map((variable) => (
          <s-button
            key={variable.token}
            type="button"
            onClick={() => {
              if (sourceMode) {
                setSourceValue((prev) => `${prev}${variable.token}`);
                return;
              }
              editor?.chain().focus().insertContent(variable.token).run();
            }}
          >
            {variable.description ? `${variable.label} — ${variable.description}` : variable.label}
          </s-button>
        ))}
      </s-menu>
    </>
  ) : null;

  const paragraphControls = (
    <>
      <Tip
        id={`${baseId}-block-tip`}
        label={`Text style: ${blockLabel}`}
        icon="text-title"
        disabled={disabled || sourceMode}
        commandFor={`${baseId}-block`}
      >
        {compact ? undefined : blockLabel}
      </Tip>
      <s-menu id={`${baseId}-block`} accessibilityLabel="Paragraph style">
        {BLOCK_OPTIONS.map((option) => (
          <s-button
            key={option.value}
            type="button"
            variant={block === option.value ? "secondary" : "tertiary"}
            onClick={() => setBlockFormat(option.value)}
          >
            {option.label}
          </s-button>
        ))}
      </s-menu>
    </>
  );

  const inlineFormat = (
    <>
      <Tip
        id={`${baseId}-bold`}
        label="Bold"
        icon="text-bold"
        pressed={active.bold}
        disabled={disabled || sourceMode || !editor}
        onClick={() => editor?.chain().focus().toggleBold().run()}
      />
      <Tip
        id={`${baseId}-italic`}
        label="Italic"
        icon="text-italic"
        pressed={active.italic}
        disabled={disabled || sourceMode || !editor}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
      />
      <Tip
        id={`${baseId}-underline`}
        label="Underline"
        icon="text-underline"
        pressed={active.underline}
        disabled={disabled || sourceMode || !editor}
        onClick={() => editor?.chain().focus().toggleUnderline().run()}
      />
    </>
  );

  const colorControls = (
    <>
      <Tip
        id={`${baseId}-color-tip`}
        label="Text colour"
        icon="text-color"
        disabled={disabled || sourceMode || !editor}
        commandFor={`${baseId}-color`}
        command="--toggle"
      />
      <s-popover id={`${baseId}-color`}>
        <s-box padding="small">
          <s-stack gap="small-200">
            <s-stack direction="inline" gap="small-200">
              {COLOR_SWATCHES.map((c) => (
                <s-button
                  key={c}
                  type="button"
                  variant="tertiary"
                  accessibilityLabel={`Colour ${c}`}
                  onClick={() => applyColor(c)}
                >
                  <span
                    style={{
                      display: "inline-block",
                      width: 16,
                      height: 16,
                      borderRadius: 4,
                      background: c,
                      border: "1px solid rgba(0,0,0,.15)",
                    }}
                  />
                </s-button>
              ))}
            </s-stack>
            <s-color-field
              label="Custom colour"
              labelAccessibilityVisibility="exclusive"
              value={customColor}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setCustomColor(next);
                applyColor(next);
              }}
            />
            <s-button
              type="button"
              variant="tertiary"
              disabled={disabled || sourceMode}
              onClick={() => editor?.chain().focus().unsetColor().run()}
            >
              Remove colour
            </s-button>
          </s-stack>
        </s-box>
      </s-popover>
    </>
  );

  const alignControls = (
    <>
      <Tip
        id={`${baseId}-align-tip`}
        label="Text alignment"
        icon={alignIcon}
        disabled={disabled || sourceMode || !editor}
        commandFor={`${baseId}-align`}
      />
      <s-menu id={`${baseId}-align`} accessibilityLabel="Text alignment">
        <s-button type="button" icon="text-align-left" onClick={() => editor?.chain().focus().setTextAlign("left").run()}>
          Align left
        </s-button>
        <s-button type="button" icon="text-align-center" onClick={() => editor?.chain().focus().setTextAlign("center").run()}>
          Align center
        </s-button>
        <s-button type="button" icon="text-align-right" onClick={() => editor?.chain().focus().setTextAlign("right").run()}>
          Align right
        </s-button>
      </s-menu>
    </>
  );

  const linkControls = (
    <>
      <Tip
        id={`${baseId}-link-tip`}
        label="Insert link"
        icon="link"
        pressed={active.link}
        disabled={disabled || sourceMode || !editor}
        commandFor={`${baseId}-link`}
        command="--toggle"
        onClick={() => {
          const current = editor?.getAttributes("link").href;
          setLinkUrl(typeof current === "string" && current ? current : "https://");
        }}
      />
      <s-popover id={`${baseId}-link`}>
        <s-box padding="base">
          <s-stack gap="small">
            <s-text-field
              label="Link URL"
              value={linkUrl}
              placeholder="https://"
              details="http(s), mailto, paths, or {{ variables }}"
              disabled={disabled}
              onInput={(event) => setLinkUrl(event.currentTarget.value)}
            />
            <s-stack direction="inline" gap="small">
              <s-button type="button" variant="primary" disabled={disabled} onClick={applyLink}>
                Apply
              </s-button>
              <s-button type="button" variant="tertiary" disabled={disabled || !active.link} onClick={removeLink}>
                Remove
              </s-button>
            </s-stack>
          </s-stack>
        </s-box>
      </s-popover>
    </>
  );

  const imageControls = (
    <>
      <Tip
        id={`${baseId}-image-tip`}
        label="Insert image"
        icon="image"
        disabled={disabled || sourceMode || !editor}
        commandFor={`${baseId}-image`}
        command="--toggle"
      />
      <s-popover id={`${baseId}-image`}>
        <s-box padding="base">
          <s-stack gap="small">
            <s-text-field
              label="Image URL"
              value={imageUrl}
              placeholder="https://"
              details="HTTPS URLs only"
              disabled={disabled}
              onInput={(event) => setImageUrl(event.currentTarget.value)}
            />
            <s-text-field
              label="Alt text"
              value={imageAlt}
              disabled={disabled}
              onInput={(event) => setImageAlt(event.currentTarget.value)}
            />
            <s-button type="button" variant="primary" disabled={disabled} onClick={applyImage}>
              Insert image
            </s-button>
          </s-stack>
        </s-box>
      </s-popover>
    </>
  );

  const listIndentClear = (
    <>
      <Tip
        id={`${baseId}-table`}
        label="Insert table"
        icon="table"
        disabled={disabled || sourceMode || !editor}
        onClick={insertTable}
      />
      <Tip
        id={`${baseId}-ul`}
        label="Bullet list"
        icon="list-bulleted"
        pressed={active.bulletList}
        disabled={disabled || sourceMode || !editor}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}
      />
      <Tip
        id={`${baseId}-ol`}
        label="Numbered list"
        icon="list-numbered"
        pressed={active.orderedList}
        disabled={disabled || sourceMode || !editor}
        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
      />
      <Tip
        id={`${baseId}-outdent`}
        label="Decrease indent"
        icon="text-indent-remove"
        disabled={disabled || sourceMode || !editor || !canLift}
        onClick={() => editor?.chain().focus().liftListItem("listItem").run()}
      />
      <Tip
        id={`${baseId}-indent`}
        label="Increase indent"
        icon="text-indent"
        disabled={disabled || sourceMode || !editor || !canSink}
        onClick={() => editor?.chain().focus().sinkListItem("listItem").run()}
      />
      <Tip
        id={`${baseId}-clear`}
        label="Clear formatting"
        icon="delete"
        disabled={disabled || sourceMode || !editor}
        onClick={clearFormatting}
      />
    </>
  );

  const overflowMenu = (
    <>
      <Tip
        id={`${baseId}-more-tip`}
        label="More formatting"
        icon="menu-horizontal"
        disabled={disabled || sourceMode || !editor}
        commandFor={`${baseId}-more`}
      />
      <s-menu id={`${baseId}-more`} accessibilityLabel="More formatting">
        <s-button
          type="button"
          variant={active.strike ? "secondary" : "tertiary"}
          onClick={() => editor?.chain().focus().toggleStrike().run()}
        >
          Strikethrough
        </s-button>
        {compact ? (
          <>
            <s-button type="button" icon="image" disabled={disabled || sourceMode} commandFor={`${baseId}-image`} command="--toggle">
              Insert image
            </s-button>
            <s-button type="button" icon="table" disabled={disabled || sourceMode} onClick={insertTable}>
              Insert table
            </s-button>
            <s-button
              type="button"
              icon="list-bulleted"
              disabled={disabled || sourceMode}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              Bullet list
            </s-button>
            <s-button
              type="button"
              icon="list-numbered"
              disabled={disabled || sourceMode}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            >
              Numbered list
            </s-button>
            <s-button
              type="button"
              icon={"text-indent-remove" as never}
              disabled={disabled || sourceMode || !canLift}
              onClick={() => editor?.chain().focus().liftListItem("listItem").run()}
            >
              Decrease indent
            </s-button>
            <s-button
              type="button"
              icon={"text-indent" as never}
              disabled={disabled || sourceMode || !canSink}
              onClick={() => editor?.chain().focus().sinkListItem("listItem").run()}
            >
              Increase indent
            </s-button>
            <s-button type="button" icon="delete" disabled={disabled || sourceMode} onClick={clearFormatting}>
              Clear formatting
            </s-button>
          </>
        ) : null}
        <s-button type="button" icon="undo" disabled={disabled || sourceMode || !canUndo} onClick={() => editor?.chain().focus().undo().run()}>
          Undo
        </s-button>
        <s-button type="button" icon="redo" disabled={disabled || sourceMode || !canRedo} onClick={() => editor?.chain().focus().redo().run()}>
          Redo
        </s-button>
      </s-menu>
    </>
  );

  return (
    <s-stack gap="small-200">
      {label ? <s-text type="strong">{label}</s-text> : null}

      <div className="approvefy-rte-shell" data-compact={compact ? "true" : "false"}>
        <div className="approvefy-rte__toolbar" ref={toolbarRef} role="toolbar" aria-label="Formatting">
          <div className="approvefy-rte__toolbar-main">
            {variableMenu}
            {variables.length ? <Sep /> : null}
            {paragraphControls}
            <Sep />
            {inlineFormat}
            <Sep />
            {colorControls}
            {alignControls}
            <Sep />
            {linkControls}
            {!compact ? (
              <>
                {imageControls}
                <Sep />
                {listIndentClear}
              </>
            ) : (
              <>
                {/* Image popover still mounted for overflow menu commandFor */}
                <span className="approvefy-rte__sr-only">{imageControls}</span>
              </>
            )}
            <Sep />
            {overflowMenu}
          </div>
          <div className="approvefy-rte__toolbar-end">
            <Tip
              id={`${baseId}-source`}
              label={sourceMode ? "Visual editor" : "HTML source"}
              icon="code"
              pressed={sourceMode}
              disabled={disabled || !editor}
              onClick={toggleSource}
            />
          </div>
        </div>

        <s-divider />

        {sourceMode ? (
          <s-box padding="small">
            <s-text-area
              label="HTML source"
              labelAccessibilityVisibility="exclusive"
              value={sourceValue}
              rows={Math.max(6, Math.ceil(minHeight / 22))}
              disabled={disabled}
              onInput={(event) => {
                setSourceValue(event.currentTarget.value);
                setSourceError(null);
              }}
            />
            {sourceError ? <s-banner tone="critical">{sourceError}</s-banner> : null}
            <s-box paddingBlockStart="small-200">
              <s-stack direction="inline" gap="small">
                <s-button type="button" variant="primary" disabled={disabled} onClick={exitSourceMode}>
                  Apply HTML
                </s-button>
                <s-button
                  type="button"
                  variant="tertiary"
                  disabled={disabled}
                  onClick={() => {
                    setSourceError(null);
                    setSourceMode(false);
                  }}
                >
                  Cancel
                </s-button>
              </s-stack>
            </s-box>
          </s-box>
        ) : (
          <div className="approvefy-rte" style={{ minHeight }}>
            {editor ? <EditorContent editor={editor} /> : <s-spinner accessibilityLabel="Loading editor" />}
          </div>
        )}
      </div>

      {helpText ? (typeof helpText === "string" ? <s-text color="subdued">{helpText}</s-text> : helpText) : null}

      <style dangerouslySetInnerHTML={{ __html: `
        .approvefy-rte-shell {
          border: 1px solid var(--p-color-border, #c9cccf);
          border-radius: var(--p-border-radius-200, 8px);
          background: var(--p-color-bg-surface, #fff);
          overflow: hidden;
        }
        .approvefy-rte-shell:focus-within {
          border-color: var(--p-color-border-focus, #005bd3);
          box-shadow: 0 0 0 1px var(--p-color-border-focus, #005bd3);
        }
        .approvefy-rte__toolbar {
          display: flex;
          align-items: center;
          gap: 2px;
          padding: 4px 6px;
          background: var(--p-color-bg-surface, #fff);
          flex-wrap: nowrap;
          min-width: 0;
        }
        .approvefy-rte__toolbar-main {
          display: flex;
          align-items: center;
          gap: 2px;
          flex: 1 1 auto;
          min-width: 0;
          flex-wrap: nowrap;
          overflow: hidden;
        }
        .approvefy-rte__toolbar-end {
          display: flex;
          align-items: center;
          flex: 0 0 auto;
          margin-inline-start: 2px;
        }
        .approvefy-rte__toolbar s-button {
          flex: 0 0 auto;
        }
        .approvefy-rte__toolbar s-divider {
          margin-inline: 2px;
          align-self: stretch;
          min-block-size: 20px;
        }
        .approvefy-rte__sr-only {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          border: 0;
        }
        .approvefy-rte .tiptap,
        .approvefy-rte .approvefy-rte__content {
          min-height: ${Math.max(120, minHeight - 8)}px;
          padding: 10px 12px;
          outline: none;
          font: inherit;
          line-height: 1.5;
          color: var(--p-color-text, #303030);
          background: var(--p-color-bg-surface, #fff);
        }
        .approvefy-rte .tiptap p,
        .approvefy-rte .approvefy-rte__content p { margin: 0 0 0.75em; }
        .approvefy-rte .tiptap p:last-child,
        .approvefy-rte .approvefy-rte__content p:last-child { margin-bottom: 0; }
        .approvefy-rte .tiptap ul,
        .approvefy-rte .tiptap ol,
        .approvefy-rte .approvefy-rte__content ul,
        .approvefy-rte .approvefy-rte__content ol {
          margin: 0 0 0.75em;
          padding-left: 1.25rem;
        }
        .approvefy-rte .tiptap a,
        .approvefy-rte .approvefy-rte__content a {
          color: var(--p-color-text-link, #005bd3);
          text-decoration: underline;
        }
        .approvefy-rte .tiptap img,
        .approvefy-rte .approvefy-rte__content img {
          max-width: 100%;
          height: auto;
        }
        .approvefy-rte .tiptap table,
        .approvefy-rte .approvefy-rte__content table {
          border-collapse: collapse;
          width: 100%;
          margin: 0 0 0.75em;
        }
        .approvefy-rte .tiptap td,
        .approvefy-rte .tiptap th,
        .approvefy-rte .approvefy-rte__content td,
        .approvefy-rte .approvefy-rte__content th {
          border: 1px solid var(--p-color-border, #c9cccf);
          padding: 6px 8px;
          vertical-align: top;
        }
        .approvefy-rte .tiptap h1,
        .approvefy-rte .tiptap h2,
        .approvefy-rte .tiptap h3,
        .approvefy-rte .approvefy-rte__content h1,
        .approvefy-rte .approvefy-rte__content h2,
        .approvefy-rte .approvefy-rte__content h3 {
          margin: 0 0 0.5em;
          line-height: 1.25;
          font-weight: 650;
        }
        .approvefy-rte .tiptap h1,
        .approvefy-rte .approvefy-rte__content h1 { font-size: 1.5rem; }
        .approvefy-rte .tiptap h2,
        .approvefy-rte .approvefy-rte__content h2 { font-size: 1.25rem; }
        .approvefy-rte .tiptap h3,
        .approvefy-rte .approvefy-rte__content h3 { font-size: 1.1rem; }
      ` }} />
    </s-stack>
  );
}

export const RichTextEditor = forwardRef(RichTextEditorInner);
RichTextEditor.displayName = "RichTextEditor";
