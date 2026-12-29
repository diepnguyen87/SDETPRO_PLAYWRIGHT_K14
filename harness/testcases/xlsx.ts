// Minimal one-sheet .xlsx writer for testcases:export, so the project needs no spreadsheet dependency.
import { crc32 } from "node:zlib";

type Sheet = { name: string; notes: string[]; header: string[]; rows: string[][]; widths: number[] };

// Indexes into cellXfs of STYLES
const STYLE = { note: 1, header: 2, body: 3 };

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";

const CONTENT_TYPES = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CONTENT_TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${CONTENT_TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${CONTENT_TYPE}.styles+xml"/></Types>`;
const ROOT_RELS = `${XML}<Relationships xmlns="${PACKAGE_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const WORKBOOK_RELS = `${XML}<Relationships xmlns="${PACKAGE_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`;
const STYLES = `${XML}<styleSheet xmlns="${MAIN_NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7ECF2"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`;

function escapeXml(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Enough for the 26 columns A–Z
function cellRef(column: number, row: number): string {
    return `${String.fromCharCode(65 + column)}${row}`;
}

function rowXml(cells: string[], row: number, style: number): string {
    const content = cells.map((text, column) => text === ""
        ? `<c r="${cellRef(column, row)}" s="${style}"/>`
        : `<c r="${cellRef(column, row)}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`);
    return `<row r="${row}">${content.join("")}</row>`;
}

// Notes (bold, one per row), an empty row, the header (bold, with a filter), then the rows
export function toXlsx({ name, notes, header, rows, widths }: Sheet): Buffer {
    const headerRow = notes.length + 2;
    const data = [
        ...notes.map((note, index) => rowXml([note], index + 1, STYLE.note)),
        rowXml(header, headerRow, STYLE.header),
        ...rows.map((row, index) => rowXml(row, headerRow + 1 + index, STYLE.body)),
    ];
    const filter = `${cellRef(0, headerRow)}:${cellRef(header.length - 1, headerRow + rows.length)}`;
    const columns = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`);
    return zip({
        "[Content_Types].xml": CONTENT_TYPES,
        "_rels/.rels": ROOT_RELS,
        "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets><sheet name="${escapeXml(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": WORKBOOK_RELS,
        "xl/styles.xml": STYLES,
        "xl/worksheets/sheet1.xml": `${XML}<worksheet xmlns="${MAIN_NS}"><cols>${columns.join("")}</cols><sheetData>${data.join("")}</sheetData><autoFilter ref="${filter}"/></worksheet>`,
    });
}

// ZIP archive with uncompressed entries
function zip(files: Record<string, string>): Buffer {
    const entries: Buffer[] = [];
    const directory: Buffer[] = [];
    let offset = 0;
    for (const [fileName, text] of Object.entries(files)) {
        const nameBytes = Buffer.from(fileName);
        const content = Buffer.from(text);
        // Shared by the local and central headers: version, flags, method, time, date (1980-01-01), crc, sizes, name length, extra length
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0);
        common.writeUInt16LE(0x21, 8);
        common.writeUInt32LE(crc32(content), 10);
        common.writeUInt32LE(content.length, 14);
        common.writeUInt32LE(content.length, 18);
        common.writeUInt16LE(nameBytes.length, 22);

        const centralTail = Buffer.alloc(14);
        centralTail.writeUInt32LE(offset, 10);
        directory.push(Buffer.from([0x50, 0x4b, 0x01, 0x02, 20, 0]), common, centralTail, nameBytes);

        const entry = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), common, nameBytes, content]);
        entries.push(entry);
        offset += entry.length;
    }
    const central = Buffer.concat(directory);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(files).length, 8);
    end.writeUInt16LE(Object.keys(files).length, 10);
    end.writeUInt32LE(central.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...entries, central, end]);
}
