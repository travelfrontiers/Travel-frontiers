export type IdentityDocumentType = "passport" | "identity_card";
export type DocumentReading = {
  document_type: IdentityDocumentType | null;
  full_name: string;
  birth_date: string;
  expires_on: string;
  document_number: string;
};

export const identityFieldLabels = {
  document_type: "tipo", document_number: "número/ID", full_name: "nome completo",
  birth_date: "data de nascimento", expires_on: "validade",
} satisfies Record<keyof DocumentReading, string>;
const identityFields = Object.keys(identityFieldLabels) as (keyof DocumentReading)[];

export function missingIdentityFields(reading: DocumentReading) {
  return identityFields.filter(field => !reading[field]).map(field => identityFieldLabels[field]);
}

const emptyReading: DocumentReading = {
  document_type: null, full_name: "", birth_date: "", expires_on: "", document_number: "",
};
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
const nameKey = (text: string) => fold(text).replace(/[^A-Z]/g, "");
const nameCase = (text: string) => text.toLocaleLowerCase("pt-PT").replace(/(^|[\s'-])\p{L}/gu, letter => letter.toLocaleUpperCase("pt-PT"));

function realDate(year: number, month: number, day: number) {
  const value = String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const parsed = new Date(value + "T00:00:00Z");
  return year >= 1850 && year <= 2200 && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : "";
}

// ICAO Doc 9303, TD1 (identity cards) and TD3 (passports).
function checkDigit(value: string) {
  const weights = [7, 3, 1];
  const sum = [...value].reduce((total, character, index) => {
    const digit = character === "<" ? 0 : /\d/.test(character) ? Number(character) : character.charCodeAt(0) - 55;
    return total + digit * weights[index % 3];
  }, 0);
  return String(sum % 10);
}

const checked = (value: string, check: string) => /^[A-Z0-9<]+$/.test(value) && /^\d$/.test(check) && checkDigit(value) === check;

const numericOcr = (value: string) => value.replace(/[OQ]/g, "0").replace(/[IL]/g, "1").replace(/Z/g, "2").replace(/S/g, "5").replace(/B/g, "8");
const mrzRow = (line: string) => fold(line).replace(/[«»]/g, "<<").replace(/[›‹>]/g, "<").replace(/\s+/g, "");

function mrzDate(value: string, digit: string, today: string, birth: boolean) {
  const digits = numericOcr(value);
  if (!/^\d{6}$/.test(digits) || !checked(digits, numericOcr(digit))) return "";
  const nowYear = Number(today.slice(0, 4));
  const shortYear = Number(digits.slice(0, 2));
  let year = Math.floor(nowYear / 100) * 100 + shortYear;
  if (birth) {
    if (realDate(year, Number(digits.slice(2, 4)), Number(digits.slice(4))) > today) year -= 100;
  } else {
    if (year > nowYear + 25) year -= 100;
    if (year < nowYear - 74) year += 100;
  }
  return realDate(year, Number(digits.slice(2, 4)), Number(digits.slice(4)));
}

function mrzName(value: string) {
  const [surnames, given = ""] = value.split(/<{2,}/, 2);
  const parts = [given, surnames].map(part => part.replace(/<+/g, " ").trim());
  if (!parts.every(part => /^[A-Z]+(?: [A-Z]+)*$/.test(part))) return "";
  return nameCase(parts.join(" "));
}

function readMrz(text: string, today: string): DocumentReading[] {
  const rows = text.split(/\r?\n/).map(mrzRow);
  const candidates: DocumentReading[] = [];
  for (let index = 0; index < rows.length - 1; index++) {
    const first = rows[index], second = rows[index + 1];
    // The fields we read end at the expiry check digit. OCR noise in the
    // optional data after that point must not discard validated fields.
    const passportFields = second.slice(0, 28);
    if (/^P[A-Z<][A-Z]{3}[A-Z<]+$/.test(first) && first.length >= 15 && first.length <= 46 &&
        /^[A-Z0-9<]{10}[A-Z<]{3}[A-Z0-9]{7}[MFX<][A-Z0-9]{7}$/.test(passportFields)) {
      const birth = mrzDate(second.slice(13, 19), second[19], today, true);
      const expiry = mrzDate(second.slice(21, 27), second[27], today, false);
      const number = second.slice(0, 9);
      if (birth || expiry) candidates.push({
        document_type: "passport", full_name: mrzName(first.slice(5)), birth_date: birth, expires_on: expiry,
        document_number: checked(number, numericOcr(second[9])) ? number.replace(/<+$/g, "") : "",
      });
    }
    if (/^I[A-Z<]PRT[A-Z0-9<]+$/.test(first) && first.length >= 15 && first.length <= 32 &&
        /^[A-Z0-9<]{18,32}$/.test(second) && /PRT/.test(second.slice(15, 18))) {
      const birth = mrzDate(second.slice(0, 6), second[6], today, true);
      const expiry = mrzDate(second.slice(8, 14), second[14], today, false);
      const number = first.slice(5, 14);
      if (birth || expiry) candidates.push({
        document_type: "identity_card", full_name: mrzName(rows[index + 2] || ""), birth_date: birth, expires_on: expiry,
        document_number: checked(number, numericOcr(first[14])) ? number.replace(/<+$/g, "") : "",
      });
    }
  }
  return candidates;
}

const months: Record<string, number> = {
  JAN:1, FEV:2, FEB:2, MAR:3, ABR:4, APR:4, MAI:5, MAY:5, JUN:6,
  JUL:7, AGO:8, AUG:8, SET:9, SEP:9, OUT:10, OCT:10, NOV:11, DEZ:12, DEC:12,
};
function printedDate(line: string) {
  const normalized = fold(line);
  const iso = normalized.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = normalized.match(/\b(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4})\b/);
  if (numeric) return realDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
  const named = normalized.match(/\b(\d{1,2})[\s./-]+([A-Z]{3})(?:\s*\/\s*([A-Z]{3}))?[\s./-]+(\d{4})\b/);
  return named ? realDate(Number(named[4]), months[named[2]] || months[named[3]], Number(named[1])) : "";
}

const birthLabel = /\b(?:DATA DE NASCIMENTO|DATE OF BIRTH|D[. ]?O[. ]?B|NASCIMENTO|NAISSANCE|BIRTH)\b/;
const expiryLabel = /\b(?:DATA DE VALIDADE|VALIDADE|DATE OF EXPIRY|DATE OF EXPIRATION|EXPIRY DATE|EXPIRATION DATE|VALIDO ATE|VALID UNTIL|VALID THRU|EXPIRY|EXPIRATION|VALIDITE)\b/;
const fieldLabel = /\b(?:NOME|NAME|NAMES|APELIDOS|SOBRENOME|SOBRENOMES|SURNAME|SURNAMES|NOM|SEXO|SEX|ISSUE|EMISSAO|EXPEDICAO|VALIDADE|EXPIRY|NASCIMENTO|BIRTH|NACIONALIDADE|NATIONALITY|DOCUMENTO|DOCUMENT)\b/;
function labelledDate(lines: string[], label: RegExp) {
  for (let index = 0; index < lines.length; index++) {
    if (!label.test(fold(lines[index]))) continue;
    const onLabel = printedDate(lines[index]);
    if (onLabel) return onLabel;
    for (const following of lines.slice(index + 1, index + 3)) {
      if (fieldLabel.test(fold(following))) break;
      const value = printedDate(following);
      if (value) return value;
    }
  }
  return "";
}
function labelledName(lines: string[], label: RegExp) {
  for (let index = 0; index < lines.length; index++) {
    const match = fold(lines[index]).match(label);
    if (!match || match.index === undefined) continue;
    const inline = lines[index].slice(match.index + match[0].length).replace(/^\s*[:|–-]\s*/, "").trim();
    for (const candidate of [inline, lines[index + 1]?.trim() || ""]) {
      if (candidate.length >= 2 && candidate.length <= 160 && /^[\p{L}][\p{L}\p{M} '-]+$/u.test(candidate) &&
          !fieldLabel.test(fold(candidate))) return nameCase(candidate);
    }
  }
  return "";
}

const numberLabel = /(?:\b(?:NUMERO|N(?:\.?\s*[º°O])?)\.?\s*(?:D[EO]\s+)?(?:DOCUMENTO|PASSAPORTE|CARTAO)\b|\b(?:DOCUMENT|PASSPORT)\s+(?:NUMBER|NO\.?|N[°º]|#))/g;
function printedDocumentNumber(lines: string[]) {
  const found = new Set<string>();
  for (let index = 0; index < lines.length; index++) {
    const line = fold(lines[index]);
    const label = [...line.matchAll(numberLabel)].at(-1);
    if (!label || label.index === undefined) continue;
    const tail = line.slice(label.index + label[0].length).replace(/^[\s:|/–-]+/, "");
    const value = tail || fold(lines[index + 1] || "");
    if (printedDate(value) || !/^[A-Z0-9]+(?:[ -][A-Z0-9]+){0,3}$/.test(value)) continue;
    const number = value.replace(/ /g, "");
    if (/^(?=[A-Z0-9-]*\d)[A-Z0-9][A-Z0-9-]{4,19}$/.test(number)) found.add(number);
  }
  return found.size === 1 ? [...found][0] : "";
}

// The large numbered labels on the Portuguese passport can be read even
// when the small bilingual labels and MRZ are damaged. OCR often confuses
// brackets with braces, O with zero, or the opening bracket with I/1/J.
const coverFieldLabel = (field: "01" | "02" | "05" | "11") => {
  const digits = field.replace("0", "[0O]?");
  // Partial OCR may omit the opening bracket/leading zero, or render the
  // closing bracket as 1. Require whitespace or end of line after the label.
  return new RegExp(`^(?:[\\[({I1LJ|]\\s*${digits}\\s*[\\])}I1L|]|${digits}\\s*[\\])}])(?=\\s|$)\\s*`);
};
const anyCoverField = /^(?:[\[({I1LJ|]\s*[0O1]?\d\s*[\])}I1L|]|[0O1]?\d\s*[\])}])(?=\s|$)/;
export const isPortuguesePassportCoverLabel = (line: string) => (["01", "02", "05", "11"] as const).some(field => coverFieldLabel(field).test(fold(line.trim())));
function coverFields(scan: string) {
  const lines = scan.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  function date(field: "05" | "11") {
    const label = coverFieldLabel(field);
    const dates = new Set<string>();
    for (const [index, line] of lines.entries()) {
      if (!label.test(fold(line))) continue;
      const next = lines[index + 1] || "";
      // Do not mistake the next numbered field for the value of this field.
      const value = printedDate(line) || (!anyCoverField.test(fold(next)) && !fieldLabel.test(fold(next)) ? printedDate(next) : "");
      if (value) dates.add(value);
    }
    return dates.size === 1 ? [...dates][0] : "";
  }
  const surname = labelledName(lines, coverFieldLabel("01"));
  const given = labelledName(lines, coverFieldLabel("02"));
  return { full_name: surname && given ? given + " " + surname : "", birth_date: date("05"), expires_on: date("11") };
}

export function readPortuguesePassportCover(scans: string[]) {
  const complete = scans.map(coverFields).filter(fields =>
    fields.full_name && fields.birth_date && fields.expires_on && fields.birth_date < fields.expires_on);
  const first = complete[0];
  return first && complete.every(fields => nameKey(fields.full_name) === nameKey(first.full_name) &&
    fields.birth_date === first.birth_date && fields.expires_on === first.expires_on) ? first : null;
}

// A missing expiry or birth date must not discard an otherwise legible name.
// A field is suggested only when the numbered candidates agree. Confirmed MRZ
// fields keep precedence; the review checkbox remains mandatory in the CRM.
function partialCoverFields(scans: string[], result: DocumentReading, today: string) {
  const candidates = scans.map(coverFields).filter(fields =>
    (!fields.birth_date || fields.birth_date <= today) &&
    (!fields.birth_date || !fields.expires_on || fields.birth_date < fields.expires_on) &&
    (!result.birth_date || !fields.birth_date || result.birth_date === fields.birth_date) &&
    (!result.expires_on || !fields.expires_on || result.expires_on === fields.expires_on) &&
    (!result.full_name || !fields.full_name || nameKey(result.full_name) === nameKey(fields.full_name)));
  const unique = (values: string[], key = (value: string) => value) => {
    const nonempty = values.filter(Boolean);
    return nonempty.length && new Set(nonempty.map(key)).size === 1 ? nonempty[0] : "";
  };
  const names = unique(candidates.map(fields => fields.full_name), nameKey);
  // Numbered dates are meaningful when a second field of the same cover was
  // recognized; a stray "[11]" elsewhere is not passport evidence.
  const dates = candidates.filter(fields => fields.full_name || (fields.birth_date && fields.expires_on));
  return { full_name: names, birth_date: unique(dates.map(fields => fields.birth_date)), expires_on: unique(dates.map(fields => fields.expires_on)) };
}

function readPortuguesePassportZone(scans: string[], today: string, cover: NonNullable<ReturnType<typeof readPortuguesePassportCover>>, printedNumbers: string[]) {
  const found = new Set<string>();
  const rowsWithNumberCheck: { digit: string; machineNumber: string | undefined }[] = [];
  let matchingDates = false;
  const coverBirthDigits = cover.birth_date.slice(2).replace(/-/g, "");
  for (const scan of scans) {
    const rows = scan.split(/\r?\n/).map(mrzRow).filter(Boolean);
    for (let index = 0; index < rows.length; index++) {
      // A damaged right half of the MRZ must not discard the independently
      // checked number and birth date at its start. Require the complete
      // printed cover and both check digits; never accept an unchecked number.
      const prefix = rows[index].match(/^([A-Z]{2}[0-9OQILZSB]{6})<([0-9OQILZSB])PRT([0-9OQILZSB]{6})([0-9OQILZSB])/);
      if (prefix) {
        const number = prefix[1].slice(0, 2) + numericOcr(prefix[1].slice(2));
        if (checked(number + "<", numericOcr(prefix[2])) &&
            mrzDate(prefix[3], prefix[4], today, true) === cover.birth_date) found.add(number);
      }
      // Sparse OCR can split the bottom row or lose its leading characters.
      for (const row of [rows[index], rows[index] + (rows[index + 1] || "")]) {
        const zone = row.match(/([A-Z0-9<])?PRT([A-Z0-9]{6})([A-Z0-9])[MFX<]([A-Z0-9]{6})([A-Z0-9])/);
        if (!zone) continue;
        const [, digit, birth, birthCheck, expiry, expiryCheck] = zone;
        if (mrzDate(expiry, expiryCheck, today, false) !== cover.expires_on) continue;
        const birthMatches = mrzDate(birth, birthCheck, today, true) === cover.birth_date;
        matchingDates ||= birthMatches;
        // The final TD3 check covers the document number even when its own
        // check digit is lost. Require the optional data check as well.
        const tail = zone.index === undefined ? "" : row.slice(zone.index + zone[0].length);
        if (birthMatches && /^[A-Z0-9<]{14}\d{2}$/.test(tail) && checked(tail.slice(0, 14), tail[14])) {
          const composite = numericOcr(birth + birthCheck + expiry + expiryCheck) + tail.slice(0, 15);
          for (const raw of printedNumbers) {
            const number = raw.slice(0, 2) + numericOcr(raw.slice(2));
            const field = number + "<";
            if (/^[A-Z]{2}\d{6}$/.test(number) && checked(field + checkDigit(field) + composite, tail[15])) found.add(number);
          }
        }
        // A different crop may have read the birth year. Borrow the number's
        // check digit only if the remaining date evidence identifies this row.
        if (!digit || !/^\d$/.test(numericOcr(digit)) ||
            (!birthMatches && !(numericOcr(birth).slice(2) === coverBirthDigits.slice(2) &&
              checked(coverBirthDigits, numericOcr(birthCheck))))) continue;
        rowsWithNumberCheck.push({ digit, machineNumber: birthMatches
          ? row.slice(0, zone.index).match(/([A-Z]{2}[A-Z0-9]{6})<$/)?.[1] : undefined });
      }
    }
  }
  if (matchingDates) for (const { digit, machineNumber } of rowsWithNumberCheck) {
    for (const raw of machineNumber ? [...printedNumbers, machineNumber] : printedNumbers) {
      const number = raw.slice(0, 2) + numericOcr(raw.slice(2));
      if (/^[A-Z]{2}\d{6}$/.test(number) && checked(number + "<", numericOcr(digit))) found.add(number);
    }
  }
  return found.size === 1 ? [...found][0] : "";
}

// A finger can hide the start of both passport MRZ lines while the nationality,
// dates and their check digits remain readable. Use the printed number only
// when it is beside the printed country code and its MRZ check digit agrees.
function partialPortuguesePassport(scans: string[], today: string) {
  const numbers = new Set<string>();
  const rows: { birth: string; expiry: string; numberCheck: string }[] = [];
  for (const scan of scans) {
    const lines = scan.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (const [index, line] of lines.entries()) {
      if (fold(line) === "PRT") {
        const printed = fold(lines[index + 1] || "").replace(/\s/g, "");
        if (/^[A-Z]{2}[0-9OQILZSB]{6}$/.test(printed)) numbers.add(printed.slice(0, 2) + numericOcr(printed.slice(2)));
      }
      const zone = mrzRow(line).match(/([0-9OQILZSB])PRT([0-9OQILZSB]{6})([0-9OQILZSB])[MFX<]([0-9OQILZSB]{6})([0-9OQILZSB])/);
      if (!zone) continue;
      const birth = mrzDate(zone[2], zone[3], today, true);
      const expiry = mrzDate(zone[4], zone[5], today, false);
      if (birth && expiry && birth < expiry) rows.push({birth, expiry, numberCheck: numericOcr(zone[1])});
    }
  }
  if (!rows.length || rows.some(r => r.birth !== rows[0].birth || r.expiry !== rows[0].expiry)) return null;
  const verified = [...numbers].filter(n => rows.every(r => checked(n + "<", r.numberCheck)));
  return {birth: rows[0].birth, expiry: rows[0].expiry, number: verified.length === 1 ? verified[0] : ""};
}

export function readIdentityPage(scans: string[], today: string, passportNumbers: string[] = []): DocumentReading {
  const verified = scans.flatMap(scan => readMrz(scan, today));
  const fingerprints = new Set(verified.filter(reading => reading.document_number).map(reading => reading.document_type + ":" + reading.document_number));
  if (fingerprints.size > 1) throw new Error("Foram lidos documentos diferentes. Escolhe apenas as páginas ou faces do mesmo documento.");
  const lines = scans.flatMap(scan => scan.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
  const normalized = fold(lines.join("\n"));
  const result = { ...emptyReading };
  for (const candidate of verified) {
    result.document_type ||= candidate.document_type;
    result.full_name ||= candidate.full_name;
    result.birth_date ||= candidate.birth_date;
    result.expires_on ||= candidate.expires_on;
    result.document_number ||= candidate.document_number;
  }
  if (/\bCARTAO\s+DE\s+CIDADAO\b/.test(normalized) && /\b(PASSAPORTE|PASSPORT|PASSEPORT)\b/.test(normalized)) {
    throw new Error("Foram encontrados tipos de documento diferentes. Lê um documento de cada vez.");
  }
  if (!result.document_type) {
    if (/\bCARTAO\s+DE\s+CIDADAO\b/.test(normalized)) result.document_type = "identity_card";
    else if (/\b(PASSAPORTE|PASSPORT|PASSEPORT)\b/.test(normalized) ||
      (readPortuguesePassportCover(scans) && lines.some(line => /^P[A-Z<]PRT[A-Z<]{4}/.test(mrzRow(line))))) result.document_type = "passport";
  }
  if (result.document_type === "passport") {
    const partial = partialPortuguesePassport(scans, today);
    if (partial && (!result.birth_date || partial.birth === result.birth_date) &&
        (!result.expires_on || partial.expiry === result.expires_on)) {
      result.birth_date ||= partial.birth;
      result.expires_on ||= partial.expiry;
      result.document_number ||= partial.number;
    }
  }
  const printedNumber = printedDocumentNumber(lines);
  result.document_number ||= printedNumber;
  const printedBirth = labelledDate(lines, birthLabel);
  const printedExpiry = labelledDate(lines, expiryLabel);
  // A matching full printed year resolves the century ambiguity in the MRZ.
  if (printedBirth && printedBirth <= today && (!result.birth_date || printedBirth.slice(2) === result.birth_date.slice(2))) result.birth_date = printedBirth;
  if (printedExpiry && (!result.expires_on || printedExpiry.slice(2) === result.expires_on.slice(2))) result.expires_on = printedExpiry;
  const surname = labelledName(lines, /\b(?:APELIDOS?|SOBRENOMES?|SURNAMES?|FAMILY NAMES?|NOM DE FAMILLE)\b/);
  const given = labelledName(lines, /\b(?:NOME\(S\)|NOMES?|GIVEN NAME(?:S|\(S\))?|FIRST NAMES?|PRENOMS?)(?=\W|$)/);
  const printedName = labelledName(lines, /\b(?:NOME COMPLETO|FULL NAME|NOM COMPLET)\b/) || (given && surname ? given + " " + surname : "");
  const cover = result.document_type === "passport" ? readPortuguesePassportCover(scans) : null;
  if (cover && cover.birth_date <= today && !verified.some(candidate =>
    (candidate.birth_date && candidate.birth_date !== cover.birth_date) ||
    (candidate.expires_on && candidate.expires_on !== cover.expires_on) ||
    (candidate.full_name && nameKey(candidate.full_name) !== nameKey(cover.full_name)))) {
    const checkedNumber = readPortuguesePassportZone(scans, today, cover, [printedNumber, ...passportNumbers].filter(Boolean));
    result.full_name = cover.full_name;
    result.birth_date = cover.birth_date;
    result.expires_on = cover.expires_on;
    if (!verified.some(candidate => candidate.document_number)) {
      const partial = partialPortuguesePassport(scans, today);
      const matchedPartial = partial && partial.birth === cover.birth_date && partial.expiry === cover.expires_on ? partial.number : "";
      // Do not lose a uniquely and explicitly labelled printed number just
      // because the name/dates were recovered from the much larger panel.
      // Unlabelled crop candidates still require a matching MRZ check digit.
      const labelledNumber = printedNumber && passportNumbers.every(raw => raw.slice(0, 2) + numericOcr(raw.slice(2)) === printedNumber) ? printedNumber : "";
      result.document_number = checkedNumber || matchedPartial || labelledNumber;
    }
  }
  const fields = result.document_type === "passport" ? partialCoverFields(scans, result, today) : null;
  if (fields) {
    if (fields.full_name && (!result.full_name || nameKey(fields.full_name) === nameKey(result.full_name))) result.full_name = fields.full_name;
    if (!result.birth_date && fields.birth_date && (!result.expires_on || fields.birth_date < result.expires_on)) result.birth_date = fields.birth_date;
    if (!result.expires_on && fields.expires_on && (!result.birth_date || fields.expires_on > result.birth_date)) result.expires_on = fields.expires_on;
  }
  if (printedName && !result.full_name) result.full_name = printedName;
  else if (printedName && nameKey(printedName) === nameKey(result.full_name) && !fields?.full_name) result.full_name = printedName;
  if (result.birth_date && result.expires_on && result.expires_on < result.birth_date) result.expires_on = "";
  return result;
}

export function combineIdentityPages(pages: DocumentReading[]): DocumentReading {
  const [first, second] = [...pages].sort((a, b) =>
    identityFields.filter(field => b[field]).length - identityFields.filter(field => a[field]).length);
  if (!first) return { ...emptyReading };
  if (!second || identityFields.every(field => !second[field])) return first;
  const namesMatch = Boolean(first.full_name && second.full_name && nameKey(first.full_name) === nameKey(second.full_name));
  const numbersMatch = Boolean(first.document_number && first.document_number === second.document_number);
  const conflicts = identityFields.some(field =>
    first[field] && second[field] && (field === "full_name" ? !namesMatch : first[field] !== second[field]));
  if (conflicts) throw new Error("As páginas têm dados diferentes. Escolhe apenas as faces do mesmo documento.");
  // Without evidence that the pages match, keep the most complete reading on its own.
  if (!numbersMatch && !(namesMatch && first.birth_date && first.birth_date === second.birth_date)) return first;
  return {
    document_type: first.document_type || second.document_type,
    document_number: first.document_number || second.document_number,
    full_name: first.full_name || second.full_name,
    birth_date: first.birth_date || second.birth_date,
    expires_on: first.expires_on || second.expires_on,
  };
}
