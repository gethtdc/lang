import type {
    ConfigPrimitive,
    ConfigValue,
    DirectiveConfig,
    RulesetAST,
    RuleTypesAST,
    TableCellAST,
    Token,
} from "./types.js";

const HTDC_SYMBOLS = {
    dir: '/',
    twoChar: {
        commentBegin: '/*',
        commentEnd: '*/',
        br: '\\n',
    },
};
const TEXT_DIRECTIVES: ReadonlySet<string> = new Set([
    'filename', 'title', 'subtitle', 'author', 'authors', 'date', 'lang',
    'keywords', 'h1', 'h2', 'h3', 'h4',
]);
const META_DIRECTIVES: ReadonlySet<string> = new Set([
    'filename', 'title', 'subtitle', 'author', 'authors', 'date', 'lang', 'keywords',
]);
const HEADING_DIRECTIVES: ReadonlySet<string> = new Set(['h1', 'h2', 'h3', 'h4']);
const LIST_TYPES: ReadonlySet<string> = new Set(['ul', 'ol', 'dl']);
const IMG_DIRECTIVE = 'img';

/** Container directives that open a frame closed by `/end<name>` or `/end`. */
const CONTAINER_DIRECTIVES: ReadonlyMap<string, RuleTypesAST> = new Map([
    ['section', 'section'],
    ['abstract', 'abstract'],
    ['blockquote', 'blockquote'],
    ['figure', 'figure'],
    ['footnote', 'footnote'],
    ['table', 'table'],
    ['bibliography', 'bibliography'],
]);

const END_DIRECTIVES: ReadonlyMap<string, string> = new Map([
    ['endsection', 'section'],
    ['endabstract', 'abstract'],
    ['endblockquote', 'blockquote'],
    ['endfigure', 'figure'],
    ['endfootnote', 'footnote'],
    ['endtable', 'table'],
    ['endbibliography', 'bibliography'],
    ['endlist', 'list'],
]);

const END_RULE_BY_CONTAINER: ReadonlyMap<string, RuleTypesAST> = new Map([
    ['section', 'endsection'],
    ['abstract', 'endabstract'],
    ['blockquote', 'endblockquote'],
    ['figure', 'endfigure'],
    ['footnote', 'endfootnote'],
    ['table', 'endtable'],
    ['bibliography', 'endbibliography'],
    ['list', 'endlist'],
]);

const TABLE_GROUP_DIRECTIVES: ReadonlyMap<string, RuleTypesAST> = new Map([
    ['head', 'tableHead'],
    ['body', 'tableBody'],
    ['foot', 'tableFoot'],
]);

function logError(msg: string, options?: { pos?: { line: number, char: number } }) {
    const loc = options?.pos ? `${options.pos.line}:${options.pos.char} — ` : '';
    console.error(`\x1b[31m\x1b[1mERROR\x1b[0m  ${loc}${msg}`);
    return;
}

interface ConfigBounds {
    start: number,
    end: number,
}

/** Index of the `}` matching the `{` at `start`, ignoring quoted braces. */
function matchingBrace(text: string, start: number): number {
    let depth = 0;
    let quote: '"' | "'" | undefined;
    let escaped = false;

    for (let i = start; i < text.length; i++) {
        const char = text[i];

        if (escaped) {
            escaped = false;
            continue;
        }
        if (char === '\\' && quote) {
            escaped = true;
            continue;
        }
        if (quote) {
            if (char === quote) quote = undefined;
            continue;
        }
        if (char === '"' || char === "'") {
            quote = char;
            continue;
        }
        if (char === '{') depth++;
        if (char === '}') {
            depth--;
            if (depth === 0) return i;
        }
    }

    return -1;
}

/** True when the body holds a top-level `key: value` pair (or is empty). */
function looksLikeConfig(body: string): boolean {
    if (body.trim() === '') return true;

    let depth = 0;
    let quote: '"' | "'" | undefined;
    let escaped = false;

    for (const char of body) {
        if (escaped) {
            escaped = false;
            continue;
        }
        if (char === '\\' && quote) {
            escaped = true;
            continue;
        }
        if (quote) {
            if (char === quote) quote = undefined;
            continue;
        }
        if (char === '"' || char === "'") quote = char;
        else if (char === '{' || char === '[') depth++;
        else if (char === '}' || char === ']') depth--;
        else if (char === ':' && depth === 0) return true;
    }

    return false;
}

/**
 * Find the trailing config object of a directive's text. Config objects nest,
 * so the config is the outermost `{ ... }` pair that closes at the end of
 * the text and holds top-level `key: value` pairs. A bare brace pair in the
 * text (e.g. `{braces}`) is not a config object.
 */
function findConfigBounds(text: string): ConfigBounds | undefined {
    const trimmedEnd = text.trimEnd().length - 1;
    if (trimmedEnd <= 0 || text[trimmedEnd] !== '}') return undefined;

    for (let start = 0; start < trimmedEnd; start++) {
        if (text[start] !== '{') continue;
        if (matchingBrace(text, start) !== trimmedEnd) continue;
        if (!looksLikeConfig(text.slice(start + 1, trimmedEnd))) continue;
        return { start, end: trimmedEnd };
    }

    return undefined;
}

/** Net `{`/`}` balance of a statement, ignoring quoted braces. */
function braceBalance(text: string): number {
    let depth = 0;
    let quote: '"' | "'" | undefined;
    let escaped = false;

    for (const char of text) {
        if (escaped) {
            escaped = false;
            continue;
        }
        if (char === '\\' && quote) {
            escaped = true;
            continue;
        }
        if (quote) {
            if (char === quote) quote = undefined;
            continue;
        }
        if (char === '"' || char === "'") quote = char;
        else if (char === '{') depth++;
        else if (char === '}') depth--;
    }

    return depth;
}

/** Split on `;`, `,` or newlines at the top level, ignoring quotes/nesting. */
function splitConfigPairs(source: string): string[] {
    const pairs: string[] = [];
    let current = '';
    let depth = 0;
    let quote: '"' | "'" | undefined;
    let escaped = false;

    for (const char of source) {
        if (escaped) {
            current += char;
            escaped = false;
            continue;
        }

        if (char === '\\' && quote) {
            current += char;
            escaped = true;
            continue;
        }

        if (quote) {
            current += char;
            if (char === quote) quote = undefined;
            continue;
        }

        if (char === '"' || char === "'") {
            quote = char;
            current += char;
            continue;
        }

        if (char === '{' || char === '[') depth++;
        if (char === '}' || char === ']') depth--;

        if (depth === 0 && (char === ';' || char === ',' || char === '\n')) {
            pairs.push(current);
            current = '';
            continue;
        }

        current += char;
    }

    if (current.trim()) pairs.push(current);
    return pairs;
}

function parseConfigPrimitive(raw: string): ConfigPrimitive {
    const value = raw.trim();
    const quoted = /^(['"])([\s\S]*)\1$/.exec(value);
    if (quoted) return quoted[2].replace(/\\([\\"'])/g, '$1');

    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;

    // CSS-style percentages are normalized to fractions of 1 (e.g. 50% -> 0.5).
    if (/^-?(?:\d+\.?\d*|\.\d+)%$/.test(value)) return Number(value.slice(0, -1)) / 100;
    if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(value)) return Number(value);

    return value;
}

function parseConfigValue(raw: string, line: number): ConfigValue {
    const value = raw.trim();

    if (value.startsWith('{') && matchingBrace(value, 0) === value.length - 1) {
        return parseConfig(value.slice(1, -1), line);
    }

    if (value.startsWith('[') && value.endsWith(']')) {
        const body = value.slice(1, -1).trim();
        if (body === '') return [];
        return splitConfigPairs(body).map((entry) => parseConfigValue(entry, line));
    }

    return parseConfigPrimitive(value);
}

function parseConfig(source: string, line: number): DirectiveConfig {
    const config: DirectiveConfig = {};

    for (const raw of splitConfigPairs(source)) {
        const entry = raw.trim();
        if (!entry) continue;

        const colon = entry.indexOf(':');
        if (colon < 0 || !entry.slice(0, colon).trim()) {
            logError(`Invalid config entry "${entry}" (expected key: value)`, { pos: { line, char: 1 } });
            continue;
        }

        config[entry.slice(0, colon).trim()] = parseConfigValue(entry.slice(colon + 1), line);
    }

    return config;
}

interface ParsedDirective {
    name: string,
    variant?: string,
    txt: string,
    config?: DirectiveConfig,
}

/** Parse `/name.type? txt? {configObject}?` into its parts. */
function parseDirectiveStatement(statement: string, line: number): ParsedDirective | undefined {
    const match = /^\/([a-zA-Z0-9_-]+)(?:\.([a-zA-Z0-9_.-]+))?(?:\s+([\s\S]*))?$/.exec(statement);
    if (!match) return undefined;

    let txt = (match[3] ?? '').trim();
    let config: DirectiveConfig | undefined;
    const bounds = findConfigBounds(txt);

    if (bounds) {
        config = parseConfig(txt.slice(bounds.start + 1, bounds.end), line);
        txt = (txt.slice(0, bounds.start) + txt.slice(bounds.end + 1)).trim();
    }

    return { name: match[1], variant: match[2], txt, config };
}

/** Consume indented continuation lines of a multi-line config object. */
function collectDirective(lines: string[], start: number) {
    let statement = lines[start].trimStart();
    let end = start;

    // The opening brace may start the directive or begin the next indented line.
    const nextLine = lines[start + 1];
    const openingBraceNextLine = nextLine !== undefined && /^[ \t]*\{/.test(nextLine);
    if (braceBalance(statement) <= 0 && !openingBraceNextLine) return { statement, end };

    while (end + 1 < lines.length) {
        const next = lines[end + 1];
        if (next.trim() === '') break;

        // A bare closing brace is conventionally flush with the directive.
        // Every other continuation line must be indented.
        const bareCloser = next.trim() === '}' && braceBalance(statement) > 0;
        const nextIsDirective = next.startsWith(HTDC_SYMBOLS.dir);
        if (!bareCloser && !/^[ \t]/.test(next)) {
            if (!nextIsDirective) {
                logError('Config continuation lines must be indented', { pos: { line: end + 2, char: 1 } });
            }
            break;
        }

        end++;
        statement += '\n' + next;
        if (braceBalance(statement) <= 0 && findConfigBounds(statement.replace(/^\/\S+\s*/, ''))) break;
        if (braceBalance(statement) <= 0 && !openingBraceNextLine) break;
    }

    return { statement, end };
}

function configWidth(config: DirectiveConfig | undefined): number | undefined {
    const value = config?.width;
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? value
        : undefined;
}

/** Split `/img <path> [width]` into its path and optional width fraction. */
function parseImageArgs(txt: string): { path: string, width?: number } {
    const parts = txt.trim().split(/\s+/).filter(Boolean);
    const last = parts[parts.length - 1];
    const widthMatch = last && /^(\d*\.?\d+)(%)?$/.exec(last);

    if (widthMatch && parts.length > 1) {
        const value = Number(widthMatch[1]);
        if (Number.isFinite(value) && value >= 0) {
            parts.pop();
            return {
                path: parts.join(' '),
                width: widthMatch[2] ? value / 100 : value,
            };
        }
    }

    return { path: parts.join(' ') };
}

/** Split a table row line into cells on unescaped `|` separators. */
function parseTableRow(line: string, lineNumber: number): TableCellAST[] {
    let body = line.trim();
    if (body.startsWith('|')) body = body.slice(1);
    if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);

    const rawCells: string[] = [];
    let current = '';

    for (let i = 0; i < body.length; i++) {
        if (body[i] === '\\' && body[i + 1] === '|') {
            current += '|';
            i++;
            continue;
        }
        if (body[i] === '|') {
            rawCells.push(current);
            current = '';
            continue;
        }
        current += body[i];
    }
    rawCells.push(current);

    return rawCells.map((raw) => {
        let txt = raw.trim();
        let config: DirectiveConfig | undefined;
        const bounds = findConfigBounds(txt);

        if (bounds) {
            config = parseConfig(txt.slice(bounds.start + 1, bounds.end), lineNumber);
            txt = (txt.slice(0, bounds.start) + txt.slice(bounds.end + 1)).trim();
        }

        let header = config?.header === true;
        if (config && 'header' in config) {
            const { header: _header, ...rest } = config;
            config = Object.keys(rest).length === 0 ? undefined : rest;
        }

        if (txt.startsWith('= ')) {
            header = true;
            txt = txt.slice(2).trim();
        } else if (txt === '=') {
            header = true;
            txt = '';
        }

        return {
            txt,
            ...(config === undefined ? {} : { config }),
            ...(header ? { header } : {}),
        };
    });
}

function isSeparatorRow(cells: TableCellAST[]): boolean {
    return cells.length > 0
        && cells.every((cell) => /^:?-{3,}:?$/.test(cell.txt) && !cell.config && !cell.header);
}

/** Turn `.htdc` source into a flat list of tokens. */
export function tokenize(src: string): Token[] {
    const tokens: Token[] = [];
    const twoCharValues = new Set(Object.values(HTDC_SYMBOLS.twoChar ?? {}));
    const singleCharValues = new Set(
        Object.entries(HTDC_SYMBOLS)
            .filter(([key]) => key !== 'twoChar')
            .map(([, val]) => val)
    );

    let line = 1;
    let char = 1;
    let i = 0;

    while (i < src.length) {
        const c = src[i];

        if (c === '\r') {
            i++;
            continue;
        }

        if (c === '\n') {
            tokens.push({ type: 'SYMBOL', value: c, line, char });
            line++;
            char = 1;
            i++;
            continue;
        }

        if (/\s/.test(c)) {
            tokens.push({ type: 'SPACE', value: c, line, char });
            char++;
            i++;
            continue;
        }

        if (i + 1 < src.length) {
            const twoChar = src.slice(i, i + 2);
            if (twoCharValues.has(twoChar)) {
                tokens.push({ type: 'SYMBOL', value: twoChar, line, char });
                i += 2;
                char += 2;
                continue;
            }
        }

        if (singleCharValues.has(c)) {
            tokens.push({ type: 'SYMBOL', value: c, line, char });
            i++;
            char++;
            continue;
        }

        if (/[a-zA-Z0-9_-]/.test(c)) {
            const startChar = char;
            let value = '';

            while (i < src.length && /[a-zA-Z0-9_-]/.test(src[i])) {
                value += src[i];
                i++;
                char++;
            }

            tokens.push({ type: 'IDENT', value, line, char: startChar });
            continue;
        }

        // Advance past unexpected characters so the loop cannot hang
        tokens.push({ type: 'UNKNOWN', value: c, line, char });
        i++;
        char++;
    }

    return tokens;
}

interface Frame {
    kind: string;
    /** List frames: source list type (`ul`/`ol`/`dl`). */
    listType?: string;
    /** List frames: text lines of the item being accumulated. */
    item?: string[];
    /** List frames: an item has been started (blocks may attach to it). */
    itemStarted?: boolean;
    /** Table frames: an explicit `/head`, `/body`, or `/foot` was seen. */
    groupSeen?: boolean;
    /** Table frames: index in the AST of the most recent row rule. */
    lastRowIndex?: number;
}

/**
 * Parse `.htdc` source into its flat AST.
 *
 * This is the low-level parser. Most consumers want {@link parseDocument},
 * which groups containers, lists, tables, and inline runs into an
 * {@link HTDCDocument}.
 */
export function parse(src: string): RulesetAST[] {
    const lines = src.replace(/\r\n?/g, '\n').split('\n');
    const ast: RulesetAST[] = [];
    const frames: Frame[] = [{ kind: 'root' }];

    let paragraph: string[] = [];

    const top = () => frames[frames.length - 1];

    function flushParagraph() {
        if (paragraph.length === 0) return;
        ast.push({ type: 'p', txt: paragraph.join(' ') });
        paragraph = [];
    }

    function flushItem(frame: Frame) {
        if (!frame.item) return;
        ast.push({ type: 'item', txt: frame.item.join(' ') });
        frame.item = undefined;
    }

    /** Close every open list frame, emitting `endlist` for each. */
    function closeLists() {
        while (top().kind === 'list') {
            flushItem(top());
            frames.pop();
            ast.push({ type: 'endlist', txt: '' });
        }
    }

    /** Close frames down to and including `kind`, emitting their end rules. */
    function closeThrough(kind: string, line: number): boolean {
        const index = frames.map((frame) => frame.kind).lastIndexOf(kind);
        if (index <= 0) {
            logError(`"/end${kind}" without a matching "/${kind}"`, { pos: { line, char: 1 } });
            return false;
        }

        flushParagraph();
        while (frames.length > index) {
            const frame = frames.pop() as Frame;
            if (frame.kind === 'list') flushItem(frame);
            ast.push({ type: END_RULE_BY_CONTAINER.get(frame.kind), txt: '' });
        }
        return true;
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineNumber = i + 1;

        if (line.trim() === '') {
            flushParagraph();
            // A blank line ends any open list, as before containers existed.
            if (top().kind === 'list') closeLists();
            continue;
        }

        if (line.startsWith(HTDC_SYMBOLS.twoChar.commentBegin)) {
            flushParagraph();
            closeLists();

            let body = line.slice(HTDC_SYMBOLS.twoChar.commentBegin.length);
            let end = body.indexOf(HTDC_SYMBOLS.twoChar.commentEnd);

            if (end >= 0) {
                ast.push({ type: 'comment', txt: body.slice(0, end) });
                continue;
            }

            while (i + 1 < lines.length) {
                i++;
                const nextLine = lines[i];
                end = nextLine.indexOf(HTDC_SYMBOLS.twoChar.commentEnd);

                if (end >= 0) {
                    body += '\n' + nextLine.slice(0, end);
                    break;
                }

                body += '\n' + nextLine;
            }

            ast.push({ type: 'comment', txt: body });
            continue;
        }

        // Fenced code blocks: ```language … ```
        if (line.trimStart().startsWith('```') || /^[ \t]*\/code(?:\s|\.|$)/.test(line)) {
            flushParagraph();
            if (top().kind === 'list') {
                // Indented blocks attach to the open item; flush-left blocks
                // close the list first, as directives always have.
                if (/^[ \t]/.test(line)) flushItem(top());
                else closeLists();
            }

            let variant: string | undefined;
            let config: DirectiveConfig | undefined;
            let closer: (candidate: string) => boolean;

            if (line.trimStart().startsWith('```')) {
                variant = line.trim().slice(3).trim() || undefined;
                closer = (candidate) => candidate.trimStart().startsWith('```');
            } else {
                const collected = collectDirective(lines, i);
                i = collected.end;
                const parsed = parseDirectiveStatement(collected.statement, lineNumber);
                variant = parsed?.variant ?? (parsed?.txt || undefined);
                config = parsed?.config;
                closer = (candidate) => candidate.trim() === '/endcode';
            }

            const body: string[] = [];
            let closed = false;
            while (i + 1 < lines.length) {
                i++;
                if (closer(lines[i])) {
                    closed = true;
                    break;
                }
                body.push(lines[i]);
            }
            if (!closed) {
                logError('Unclosed code block (missing "/endcode" or closing fence)', {
                    pos: { line: lineNumber, char: 1 },
                });
            }

            ast.push({
                type: 'code',
                txt: body.length === 0 ? '' : body.join('\n') + '\n',
                variant,
                config,
            });
            continue;
        }

        if (line.trimStart().startsWith(HTDC_SYMBOLS.dir)) {
            const collected = collectDirective(lines, i);
            i = collected.end;

            if (braceBalance(collected.statement) > 0) {
                logError('Unclosed config object (missing "}")', { pos: { line: lineNumber, char: 1 } });
            }

            const parsed = parseDirectiveStatement(collected.statement, lineNumber);
            if (!parsed) {
                logError(`Invalid directive "${collected.statement.split('\n')[0]}"`, { pos: { line: lineNumber, char: 1 } });
                continue;
            }

            const { name, variant, txt, config } = parsed;

            // Table row-group markers only make sense inside a table.
            if (TABLE_GROUP_DIRECTIVES.has(name)) {
                if (top().kind !== 'table') {
                    logError(`"/${name}" is only valid inside a "/table"`, { pos: { line: lineNumber, char: 1 } });
                    continue;
                }
                flushParagraph();
                top().groupSeen = true;
                top().lastRowIndex = undefined;
                ast.push({ type: TABLE_GROUP_DIRECTIVES.get(name), txt, variant, config });
                continue;
            }

            if (name === 'entry') {
                if (top().kind !== 'bibliography') {
                    logError('"/entry" is only valid inside a "/bibliography"', { pos: { line: lineNumber, char: 1 } });
                    continue;
                }
                ast.push({ type: 'entry', txt, variant, config });
                continue;
            }

            if (top().kind === 'table' || top().kind === 'bibliography') {
                if (name === 'end' || END_DIRECTIVES.get(name) === top().kind) {
                    closeThrough(top().kind, lineNumber);
                    continue;
                }
                logError(
                    `"/${name}" is not valid inside a "/${top().kind}"`,
                    { pos: { line: lineNumber, char: 1 } },
                );
                continue;
            }

            if (name === 'end') {
                if (frames.length === 1) {
                    logError('"/end" without an open container', { pos: { line: lineNumber, char: 1 } });
                    continue;
                }
                closeThrough(top().kind, lineNumber);
                continue;
            }

            if (END_DIRECTIVES.has(name)) {
                closeThrough(END_DIRECTIVES.get(name) as string, lineNumber);
                continue;
            }

            if (name === 'list') {
                const listKind = variant ?? txt;
                if (!LIST_TYPES.has(listKind)) {
                    logError(`Unknown list type "${listKind}" (expected ul, ol or dl)`, { pos: { line: lineNumber, char: 1 } });
                    continue;
                }

                flushParagraph();
                // An indented list opened while an item is open nests inside
                // that item; a flush-left list succeeds the current list.
                if (top().kind === 'list') {
                    if (/^[ \t]/.test(line) && top().itemStarted) flushItem(top());
                    else closeLists();
                }
                frames.push({ kind: 'list', listType: listKind });
                ast.push({ type: 'list', txt: listKind, variant, config });
                continue;
            }

            if (CONTAINER_DIRECTIVES.has(name)) {
                flushParagraph();
                if (name === 'section') closeLists();
                else if (top().kind === 'list') {
                    if (/^[ \t]/.test(line)) flushItem(top());
                    else closeLists();
                }

                frames.push({ kind: name });
                ast.push({ type: CONTAINER_DIRECTIVES.get(name), txt, variant, config });

                // Container text is a first paragraph, except for sections
                // (the name) and figure/table (the caption).
                if (txt && (name === 'abstract' || name === 'blockquote')) {
                    ast.push({ type: 'p', txt });
                }
                continue;
            }

            if (TEXT_DIRECTIVES.has(name)) {
                flushParagraph();
                if (META_DIRECTIVES.has(name) || HEADING_DIRECTIVES.has(name)) closeLists();
                ast.push({ type: name as RuleTypesAST, txt, variant, config });
                continue;
            }

            if (name === IMG_DIRECTIVE) {
                flushParagraph();
                if (top().kind === 'list') {
                    if (/^[ \t]/.test(line)) flushItem(top());
                    else closeLists();
                }
                const image = parseImageArgs(txt);

                if (!image.path) {
                    logError('/img requires an image path', { pos: { line: lineNumber, char: 1 } });
                    continue;
                }

                const width = configWidth(config) ?? image.width;
                ast.push({
                    type: 'img',
                    txt: image.path,
                    variant,
                    config: width === undefined ? config : { ...config, width },
                    width,
                });
                continue;
            }

            if (name === 'toc' || name === 'hr' || name === 'br' || name === 'extension') {
                flushParagraph();
                if (top().kind === 'list') {
                    if (/^[ \t]/.test(line)) flushItem(top());
                    else closeLists();
                }
                ast.push({ type: name as RuleTypesAST, txt, variant, config });
                continue;
            }

            logError(`Unknown directive "/${name}"`, { pos: { line: lineNumber, char: 1 } });
            // Unknown directives fall through and are kept as paragraph text.
        }

        if (top().kind === 'table') {
            if (!line.trimStart().startsWith('|')) {
                logError('Table rows must start with "|"', { pos: { line: lineNumber, char: 1 } });
                continue;
            }

            const cells = parseTableRow(line, lineNumber);
            const frame = top();

            if (isSeparatorRow(cells)) {
                // Markdown-style separator: the previous row becomes the head.
                if (frame.groupSeen || frame.lastRowIndex === undefined) {
                    logError('Table separator row without a preceding header row', {
                        pos: { line: lineNumber, char: 1 },
                    });
                    continue;
                }
                const headerRow = ast[frame.lastRowIndex];
                headerRow.cells = (headerRow.cells ?? []).map((cell) => ({ ...cell, header: true }));
                ast.splice(frame.lastRowIndex, 0, { type: 'tableHead', txt: '' });
                ast.push({ type: 'tableBody', txt: '' });
                frame.groupSeen = true;
                frame.lastRowIndex = undefined;
                continue;
            }

            ast.push({ type: 'tableRow', txt: '', cells });
            frame.lastRowIndex = ast.length - 1;
            continue;
        }

        if (top().kind === 'bibliography') {
            logError('Bibliography entries use "/entry.<type> <key> { fields }"', {
                pos: { line: lineNumber, char: 1 },
            });
            continue;
        }

        if (top().kind === 'list') {
            const frame = top();
            const item = /^[ \t]*-[ \t]+([\s\S]*)$/.exec(line);

            if (item) {
                flushItem(frame);
                frame.item = [item[1].trim()];
                frame.itemStarted = true;
            } else if (frame.item) {
                frame.item.push(line.trim());
            } else if (!frame.itemStarted) {
                frame.item = [line.trim()];
                frame.itemStarted = true;
            } else {
                paragraph.push(line.trim());
            }

            continue;
        }

        paragraph.push(line.trim());
    }

    flushParagraph();
    while (frames.length > 1) {
        const frame = frames.pop() as Frame;
        if (frame.kind === 'list') flushItem(frame);
        else {
            logError(`Unclosed "/${frame.kind}" container`, { pos: { line: lines.length, char: 1 } });
        }
        ast.push({ type: END_RULE_BY_CONTAINER.get(frame.kind), txt: '' });
    }

    return ast;
}
