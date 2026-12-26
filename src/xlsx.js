(function () {
  'use strict';

  const encoder = new TextEncoder();
  const spreadsheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const drawingNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const graphicsNamespace = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const documentRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const workbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const photoSheetName = '凭证照片';
  const drawingType = 'application/vnd.openxmlformats-officedocument.drawing+xml';
  const rowHeightPoints = 18;
  const pixelsPerRow = rowHeightPoints * 4 / 3;
  const previewPadding = 8;
  const previewColumnWidth = 25;
  const crcTable = new Uint32Array(256);

  for (let index = 0; index < crcTable.length; index++) {
    let value = index;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    crcTable[index] = value;
  }

  function crc32(data) {
    let crc = 0xffffffff;
    for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function xmlText(value) {
    return String(value ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
      .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
      .replace(/\r/g, '&#13;');
  }

  function makeZip(files) {
    if (files.length > 0xffff) throw new RangeError('凭证数量超过单个 Excel 文件可容纳的上限。');
    const contents = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;

    for (const [path, content] of files) {
      const name = encoder.encode(path);
      const data = typeof content === 'string' ? encoder.encode(content) : content;
      if (offset + 30 + name.length + data.length > 0xffffffff) {
        throw new RangeError('凭证占用空间超过单个 Excel 文件可容纳的上限。');
      }
      const checksum = crc32(data);
      const local = new Uint8Array(30 + name.length);
      const localHeader = new DataView(local.buffer);
      localHeader.setUint32(0, 0x04034b50, true);
      localHeader.setUint16(4, 20, true);
      localHeader.setUint16(12, 0x0021, true);
      localHeader.setUint32(14, checksum, true);
      localHeader.setUint32(18, data.length, true);
      localHeader.setUint32(22, data.length, true);
      localHeader.setUint16(26, name.length, true);
      local.set(name, 30);

      const central = new Uint8Array(46 + name.length);
      const centralHeader = new DataView(central.buffer);
      centralHeader.setUint32(0, 0x02014b50, true);
      centralHeader.setUint16(4, 20, true);
      centralHeader.setUint16(6, 20, true);
      centralHeader.setUint16(14, 0x0021, true);
      centralHeader.setUint32(16, checksum, true);
      centralHeader.setUint32(20, data.length, true);
      centralHeader.setUint32(24, data.length, true);
      centralHeader.setUint16(28, name.length, true);
      centralHeader.setUint32(42, offset, true);
      central.set(name, 46);

      contents.push(local, data);
      directory.push(central);
      offset += local.length + data.length;
      directorySize += central.length;
    }

    const end = new Uint8Array(22);
    const endRecord = new DataView(end.buffer);
    endRecord.setUint32(0, 0x06054b50, true);
    endRecord.setUint16(8, files.length, true);
    endRecord.setUint16(10, files.length, true);
    endRecord.setUint32(12, directorySize, true);
    endRecord.setUint32(16, offset, true);
    return new Blob([...contents, ...directory, end], { type: workbookType });
  }

  function worksheet(headers, widths, rows, {
    rowNumbers, rowHeights, links, linkColumn = headers.length - 1, drawing = false,
    filter = !drawing, headings = [], integers,
  } = {}) {
    const lastColumn = String.fromCharCode(64 + headers.length);
    const cells = [headers, ...rows].map((row, rowIndex) => {
      const rowNumber = rowNumbers?.[rowIndex - 1] ?? rowIndex + 1;
      const heading = rowIndex === 0 || headings.includes(rowNumber);
      const height = rowHeights?.get(rowNumber);
      const cellXml = row.map((value, columnIndex) => {
        const column = String.fromCharCode(65 + columnIndex);
        const cell = `${column}${rowNumber}`;
        if (typeof value === 'number' && Number.isFinite(value)) {
          return integers?.has(cell) ? `<c r="${cell}"><v>${value}</v></c>`
            : `<c r="${cell}" s="${height ? 5 : 2}"><v>${value.toFixed(2)}</v></c>`;
        }
        const linked = columnIndex === linkColumn && links?.has(rowNumber);
        const style = heading ? 1 : linked ? (height ? 6 : 3) : (height ? 4 : 0);
        return `<c r="${cell}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
      }).join('');
      return `<row r="${rowNumber}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cellXml}</row>`;
    }).join('');

    const columns = widths.map((width, index) =>
      `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
    ).join('');
    const range = `A1:${lastColumn}${rowNumbers?.at(-1) ?? rows.length + 1}`;
    const linkLetter = String.fromCharCode(65 + linkColumn);
    const hyperlinkElements = links?.size ? `<hyperlinks>${Array.from(links, ([row, targetRow]) =>
      `<hyperlink ref="${linkLetter}${row}" location="${xmlText(`'${photoSheetName}'!A${targetRow}`)}"/>`
    ).join('')}</hyperlinks>` : '';
    const drawingParts = drawing ? ' xmlns:r="' + documentRelationships + '"' : '';

    return `${xmlDeclaration}<worksheet xmlns="${spreadsheetNamespace}"${drawingParts}>
      <dimension ref="${range}"/>
      <sheetViews><sheetView workbookViewId="0">
        <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
        <selection pane="bottomLeft" activeCell="A2" sqref="A2"/>
      </sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="${rowHeightPoints}"/>
      <cols>${columns}</cols>
      <sheetData>${cells}</sheetData>
      ${filter ? `<autoFilter ref="${range}"/>` : ''}${hyperlinkElements}${drawing ? '<drawing r:id="rId1"/>' : ''}
    </worksheet>`;
  }

  const styles = (withLinks) => `${xmlDeclaration}<styleSheet xmlns="${spreadsheetNamespace}">
    <fonts count="${withLinks ? 3 : 2}">
      <font><sz val="11"/><name val="Calibri"/></font>
      <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>${withLinks ? `
      <font><u/><sz val="11"/><color rgb="FF1C5672"/><name val="Calibri"/></font>` : ''}
    </fonts>
    <fills count="3">
      <fill><patternFill patternType="none"/></fill>
      <fill><patternFill patternType="gray125"/></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FF214B46"/><bgColor indexed="64"/></patternFill></fill>
    </fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="${withLinks ? 7 : 3}">
      <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
      <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${withLinks ? `
      <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
      <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
      <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
      <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>` : ''}
    </cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`;

  function layoutPhotos(expenses, receiptMap) {
    const byExpense = new Map();
    const photos = [];
    let row = 2;
    for (const expense of expenses) {
      const images = receiptMap?.get(expense.id);
      if (!images?.length) continue;
      const group = { row, photos: [] };
      byExpense.set(expense.id, group);
      for (const { bytes, width, height } of images) {
        if (!(bytes instanceof Uint8Array) || !bytes.length || !Number.isSafeInteger(width) || width < 1
          || !Number.isSafeInteger(height) || height < 1) throw new Error('凭证照片无法写入 Excel，请重试。');
        const index = photos.length + 1;
        const reference = `P${String(index).padStart(3, '0')}`;
        const scale = Math.min(1, 640 / width, 3000 / height);
        const displayWidth = Math.max(1, Math.round(width * scale));
        const displayHeight = Math.max(1, Math.round(height * scale));
        const nextRow = row + Math.ceil((displayHeight + 16) / pixelsPerRow) + 1;
        if (nextRow - 1 > 1048576) throw new RangeError('凭证照片超过单个 Excel 工作表可容纳的数量。');
        const photo = { expense, index, reference, row, bytes, width, height, displayWidth, displayHeight };
        photos.push(photo);
        group.photos.push(photo);
        row = nextRow;
      }
    }
    return { byExpense, photos };
  }

  function createPreviewLayout(firstColumn) {
    const anchors = [];
    const rowHeights = new Map();
    function add(row, photos) {
      for (const [position, photo] of photos.entries()) {
        const scale = Math.min(1, 148 / photo.width, 228 / photo.height);
        const displayWidth = Math.max(1, Math.round(photo.width * scale));
        const displayHeight = Math.max(1, Math.round(photo.height * scale));
        anchors.push({ ...photo, row: row - 1, column: firstColumn + position, displayWidth, displayHeight });
        const points = Math.ceil((displayHeight + 2 * previewPadding) * 3 / 4);
        rowHeights.set(row, Math.max(rowHeights.get(row) ?? rowHeightPoints, points));
      }
    }
    return { anchors, rowHeights, add };
  }

  function drawingFiles(sheetNumber, photos) {
    // Drawing coordinates are in EMUs, and row indices start at zero.
    const emus = (pixels) => pixels * 9525;
    const marker = (tag, column, row, x, y) => `<xdr:${tag}><xdr:col>${column}</xdr:col><xdr:colOff>${emus(x)}</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>${emus(y)}</xdr:rowOff></xdr:${tag}>`;
    const images = photos.map(({ expense, index, reference, row, column, displayWidth, displayHeight }) => {
      const inline = column !== undefined;
      const anchor = inline ? 'twoCellAnchor' : 'oneCellAnchor';
      const position = marker('from', column ?? 0, row, previewPadding, previewPadding);
      const dimensions = inline ? marker('to', column, row, previewPadding + displayWidth, previewPadding + displayHeight)
        : `<xdr:ext cx="${emus(displayWidth)}" cy="${emus(displayHeight)}"/>`;
      return `<xdr:${anchor}${inline ? ' editAs="twoCell"' : ''}>
        ${position}${dimensions}
        <xdr:pic>
          <xdr:nvPicPr><xdr:cNvPr id="${index}" name="${reference}" descr="${xmlText(expense.title)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
          <xdr:blipFill><a:blip r:embed="rId${index}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
          <xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
        </xdr:pic>
        <xdr:clientData/>
      </xdr:${anchor}>`;
    }).join('');
    const imageRelationships = photos.map(({ index }) =>
      `<Relationship Id="rId${index}" Type="${documentRelationships}/image" Target="../media/receipt${index}.jpeg"/>`
    ).join('');

    return [
      [`xl/worksheets/_rels/sheet${sheetNumber}.xml.rels`, `${xmlDeclaration}<Relationships xmlns="${packageRelationships}">
        <Relationship Id="rId1" Type="${documentRelationships}/drawing" Target="../drawings/drawing${sheetNumber}.xml"/>
      </Relationships>`],
      [`xl/drawings/drawing${sheetNumber}.xml`, `${xmlDeclaration}<xdr:wsDr xmlns:xdr="${drawingNamespace}" xmlns:a="${graphicsNamespace}" xmlns:r="${documentRelationships}">${images}</xdr:wsDr>`],
      [`xl/drawings/_rels/drawing${sheetNumber}.xml.rels`, `${xmlDeclaration}<Relationships xmlns="${packageRelationships}">${imageRelationships}</Relationships>`],
    ];
  }

  function makeWorkbook(trip, summary, receiptMap) {
    const nameById = new Map(trip.members.map(({ id, name }) => [id, name]));
    const memberName = (id) => nameById.get(id) ?? String(id ?? '');

    const { byExpense, photos } = layoutPhotos(trip.expenses, receiptMap);
    const hasPhotos = photos.length > 0;
    const expenseHeaders = ['日期', '项目', '分类', '地点', '金额', '垫付人', '参与分摊', '每人分摊'];
    const expenseWidths = [14, 27, 14, 24, 15, 16, 26, 45];
    const linkColumn = expenseHeaders.length;
    let previewCount = 0;
    for (const { photos: group } of byExpense.values()) previewCount = Math.max(previewCount, group.length);
    if (hasPhotos) {
      expenseHeaders.push('凭证编号');
      expenseWidths.push(30);
      for (let position = 1; position <= previewCount; position++) {
        expenseHeaders.push(`凭证照片 ${position}`);
        expenseWidths.push(previewColumnWidth);
      }
    }

    const expenseRow = (expense, shares) => {
      const participantIds = [...new Set(expense.participantIds)];
      const split = shares ?? globalThis.TripLedger.splitEven(expense.amountCents, participantIds);
      const row = [
        expense.date, expense.title, expense.category, expense.place,
        expense.amountCents / 100, memberName(expense.payerId),
        participantIds.map(memberName).join('、'),
        participantIds.map((id) => `${memberName(id)} ${(split[id] / 100).toFixed(2)}`).join('；'),
      ];
      if (hasPhotos) {
        row.push(byExpense.get(expense.id)?.photos.map(({ reference }) => reference).join('、') ?? '');
        for (let position = 0; position < previewCount; position++) row.push('');
      }
      return row;
    };
    const links = new Map();
    const expensePreview = createPreviewLayout(linkColumn + 1);
    const expenseRows = trip.expenses.map((expense, index) => {
      const group = byExpense.get(expense.id);
      if (group) {
        links.set(index + 2, group.row);
        expensePreview.add(index + 2, group.photos);
      }
      return expenseRow(expense);
    });

    const hasPayments = Boolean(trip.payments?.length);
    const balanceHeaders = hasPayments
      ? ['成员', '已垫付', '应分摊', '已转出', '已收款', '剩余应收应付（正收负付）']
      : ['成员', '已垫付', '应分摊', '应收应付（正收负付）'];
    const balanceWidths = hasPayments ? [18, 17, 17, 17, 17, 31] : [18, 17, 17, 28];
    const balanceRows = summary.balances.map((balance) => [
      balance.name ?? memberName(balance.id), balance.paidCents / 100, balance.shareCents / 100,
      ...(hasPayments ? [balance.sentCents / 100, balance.receivedCents / 100] : []),
      balance.netCents / 100,
    ]);

    const transferRows = summary.transfers.map((transfer) => [
      memberName(transfer.fromId), memberName(transfer.toId), transfer.amountCents / 100,
    ]);

    const { splitGroups = globalThis.TripLedger.summarize(trip).splitGroups } = summary;
    const groupLabel = globalThis.TripLedger.splitGroupLabel;
    const splitRows = splitGroups.map(({ count, items, totalCents }) => [groupLabel(count), items.length, totalCents / 100]);
    const integers = new Set(splitRows.map((_, index) => `B${index + 2}`));
    const detailHeading = splitRows.length + 3;
    const splitLinks = new Map();
    const splitPreview = createPreviewLayout(linkColumn + 2);
    splitRows.push([], ['分摊人数', ...expenseHeaders]);
    for (const { count, items } of splitGroups) {
      for (const { expense, shares } of items) {
        const group = byExpense.get(expense.id);
        if (group) {
          const row = splitRows.length + 2;
          splitLinks.set(row, group.row);
          splitPreview.add(row, group.photos);
        }
        splitRows.push([groupLabel(count), ...expenseRow(expense, shares)]);
      }
    }
    const sheets = [
      ['消费明细', worksheet(expenseHeaders, expenseWidths, expenseRows, {
        links, linkColumn, rowHeights: expensePreview.rowHeights, drawing: hasPhotos, filter: true,
      })],
      ['成员汇总', worksheet(balanceHeaders, balanceWidths, balanceRows)],
      ['转账清单', worksheet(['付款人', '收款人', hasPayments ? '还需转账金额' : '转账金额'], [18, 18, 17], transferRows)],
      ['按分摊人数', worksheet(['分摊人数', '笔数', '金额小计', ...expenseHeaders.slice(2).map(() => '')],
        [23, ...expenseWidths], splitRows, {
          links: splitLinks, linkColumn: linkColumn + 1, rowHeights: splitPreview.rowHeights, drawing: hasPhotos,
          filter: false, headings: [detailHeading], integers,
        })],
    ];
    const drawings = [];
    if (hasPhotos) {
      drawings.push([1, expensePreview.anchors], [sheets.length, splitPreview.anchors], [sheets.length + 1, photos]);
      const rows = photos.map(({ reference, expense }) => [reference, expense.date, expense.title, expense.amountCents / 100]);
      sheets.push([photoSheetName, worksheet(['凭证编号', '日期', '项目', '金额'], [16, 15, 55, 16], rows,
        { rowNumbers: photos.map(({ row }) => row), drawing: true })]);
    }
    if (hasPayments) {
      const paymentRows = trip.payments.map(({date, fromId, toId, amountCents}) =>
        [date, memberName(fromId), memberName(toId), amountCents / 100]);
      sheets.push(['已转账记录', worksheet(['日期', '转出人', '收款人', '已转账金额'], [16, 18, 18, 17], paymentRows)]);
    }

    const contentTypeOverrides = sheets.map((sheet, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('');
    const drawingTypeOverrides = drawings.map(([number]) =>
      `<Override PartName="/xl/drawings/drawing${number}.xml" ContentType="${drawingType}"/>`
    ).join('');
    const sheetReferences = sheets.map(([name], index) =>
      `<sheet name="${xmlText(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`
    ).join('');
    const sheetRelationships = sheets.map((sheet, index) =>
      `<Relationship Id="rId${index + 1}" Type="${documentRelationships}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    ).join('');

    return makeZip([
      ['[Content_Types].xml', `${xmlDeclaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="${workbookType}.main+xml"/>
        <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
        ${contentTypeOverrides}${hasPhotos ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ''}
        ${drawingTypeOverrides}
      </Types>`],
      ['_rels/.rels', `${xmlDeclaration}<Relationships xmlns="${packageRelationships}">
        <Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/>
      </Relationships>`],
      ['xl/workbook.xml', `${xmlDeclaration}<workbook xmlns="${spreadsheetNamespace}" xmlns:r="${documentRelationships}">
        <bookViews><workbookView/></bookViews><sheets>${sheetReferences}</sheets>
      </workbook>`],
      ['xl/_rels/workbook.xml.rels', `${xmlDeclaration}<Relationships xmlns="${packageRelationships}">
        ${sheetRelationships}
        <Relationship Id="rId${sheets.length + 1}" Type="${documentRelationships}/styles" Target="styles.xml"/>
      </Relationships>`],
      ['xl/styles.xml', styles(hasPhotos)],
      ...sheets.map((sheet, index) => [`xl/worksheets/sheet${index + 1}.xml`, sheet[1]]),
      ...drawings.flatMap(([number, anchors]) => drawingFiles(number, anchors)),
      ...photos.map(({ index, bytes }) => [`xl/media/receipt${index}.jpeg`, bytes]),
    ]);
  }

  globalThis.TripExport = { makeWorkbook };
})();
