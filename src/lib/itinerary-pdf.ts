import PDFDocument from "pdfkit";
import { join } from "node:path";
import type { ItineraryPhoto } from "./itinerary-images";
import type { Itinerary } from "./itinerary-word";

import { activityParts, editorialDay, guideSections, transportDetails, type Stay } from "./itinerary-guide";

const navy = "#132B2A";
const muted = "#455752";
const orange = "#A0472F";
const sand = "#F5F0E7";
const teal = "#E1EDE5";
const gold = "#D5B578";
const ivory = "#FFF9E9";
const rule = "#D3C9B9";
const margin = 42;
const width = 511;
const bottom = 785;
const shortDate = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function dateLabel(value: string, format = shortDate) {
    return value ? format.format(new Date(value + "T00:00:00Z")) : "";
}

export async function createItineraryPdf(
    itinerary: Itinerary, images: (ItineraryPhoto | null)[], logo: Buffer,
    stays: Stay[], transitDates: string[], photoQueries?: string[],
) {
    const pdf = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false,
        info: { Title: itinerary.title, Author: "Travel Frontiers" } });
    const assets = join(process.cwd(), "src", "assets", "itinerary");
    pdf.registerFont("Editorial", join(assets, "DejaVuSerif.ttf"));
    pdf.registerFont("ItineraryBody", join(assets, "DejaVuSans.ttf"));
    pdf.registerFont("ItineraryBold", join(assets, "DejaVuSans-Bold.ttf"));
    const chunks: Buffer[] = [];
    const result = new Promise<Buffer>((resolve, reject) => {
        pdf.on("data", chunk => chunks.push(chunk));
        pdf.once("end", () => resolve(Buffer.concat(chunks)));
        pdf.once("error", reject);
    });
    let page = 0;
    let y = 0;
    let section = "";
    let bandBackground = sand;
    let dayContinuation = false;
    const write = (value: string, x: number, top: number, options: {
        size?: number; bold?: boolean; font?: string; color?: string; width?: number; link?: string;
        align?: "left" | "right" | "center";
    } = {}) => {
        pdf.font(options.font ?? (options.bold ? "ItineraryBold" : "ItineraryBody")).fontSize(options.size ?? 11).fillColor(options.color ?? navy);
        if (!value) return top;
        if (options.link) pdf.save();
        pdf.text(value, x, top, { width: options.width ?? width, lineGap: 2, link: options.link,
            underline: !!options.link, align: options.align ?? "left" });
        if (options.link) pdf.restore();
        return pdf.y;
    };
    function measure(value: string, size: number, textWidth: number, bold = false, font?: string) {
        return value ? pdf.font(font ?? (bold ? "ItineraryBold" : "ItineraryBody")).fontSize(size)
            .heightOfString(value, { width: textWidth, lineGap: 2, align: "left" }) : 0;
    }
    function ruleAt(x: number, end: number, top: number, color = rule) {
        pdf.moveTo(x, top).lineTo(end, top).strokeColor(color).lineWidth(0.65).stroke();
    }
    function addPage(label: string, background = sand, continuing = false) {
        pdf.addPage();
        page++;
        section = label;
        bandBackground = background;
        dayContinuation = continuing && label.startsWith("DIA ");
        pdf.rect(0, 0, pdf.page.width, pdf.page.height).fill(background);
        write("TRAVEL FRONTIERS", margin, 26, { size: 9, bold: true, width: 180 });
        write(dayContinuation ? "ROTEIRO  /  CONTINUAÇÃO" : label, margin + 180, 26, { size: 8, bold: true, color: muted, width: width - 180, align: "right" });
        ruleAt(margin, margin + width, 43);
        ruleAt(margin, margin + width, 804);
        write("TRAVEL FRONTIERS  /  GUIA DE VIAGEM", margin, 814, { size: 8, color: muted });
        write(String(page).padStart(2, "0"), margin, 813, { size: 9, bold: true, align: "right" });
        y = 64;
    }
    function fit(height: number) {
        if (y + height > bottom) addPage(section, bandBackground, true);
    }
    function heading(title: string, subtitle?: string) {
        y = write(title, margin, y, { size: 34, font: "Editorial" }) + 8;
        if (subtitle) y = write(subtitle, margin, y, { color: muted }) + 14;
    }
    function crop(image: ItineraryPhoto, x: number, top: number, w: number, height: number) {
        pdf.save().rect(x, top, w, height).clip();
        try {
            pdf.image(image.buffer, x, top, { cover: [w, height], align: "center", valign: "center" });
            return true;
        } catch {
            // A photo may be unreadable even when its file signature is valid.
            return false;
        } finally {
            pdf.restore();
        }
    }
    function card(label: string, title: string, detail: string, background = "#FFFFFF") {
        const inner = width - 32;
        const height = 44 + measure(title, 13, inner, true) + measure(detail, 10.5, inner);
        fit(height);
        pdf.rect(margin, y, width, height).fillAndStroke(background, rule);
        const titleTop = write(label, margin + 16, y + 11, { size: 9, bold: true, color: orange, width: inner }) + 5;
        const detailTop = write(title, margin + 16, titleTop, { size: 13, bold: true, width: inner }) + 3;
        if (detail) write(detail, margin + 16, detailTop, { size: 10.5, color: muted, width: inner });
        y += height + 10;
    }

    const usedPhotos = new Map<string, ItineraryPhoto>();
    function showPhoto(item: ItineraryPhoto, x: number, top: number, w: number, h: number) {
        if (!crop(item, x, top, w, h)) return false;
        usedPhotos.set(item.source, item);
        return true;
    }
    const first = itinerary.days[0]?.date;
    const last = itinerary.days.at(-1)?.date;
    const range = [...new Set([first, last].filter((value): value is string => Boolean(value)))]
        .map(value => dateLabel(value, longDate)).join(" – ");
    const cover = photoQueries ? images[0] : images[0] ?? images.find(Boolean);

    const title = itinerary.title;
    const route = itinerary.route.map(place => place.trim()).filter(Boolean).join("  /  ");
    const coverBody = itinerary.introduction;
    // Leave room for long itinerary titles and localised dates without overlaying the photograph.
    const titleFont = "Editorial";
    const titleSize = measure(title, 58, width, false, titleFont) > 160 ? 44 : 58;
    const titleHeight = measure(title, titleSize, width, false, titleFont);
    const detailHeight = measure(range, 13, width, true) + measure(route, 10.5, width) + 32;
    const coverBand = cover ? Math.min(475, 785 - titleHeight - detailHeight - 37) : 180;

    pdf.addPage();
    page++;
    pdf.rect(0, 0, pdf.page.width, pdf.page.height).fill(navy);
    if (cover) showPhoto(cover, 0, 80, pdf.page.width, coverBand - 80);
    pdf.image(logo, margin, 16, { fit: [38, 40], align: "center", valign: "center" });
    write("TRAVEL FRONTIERS", margin + 54, 29, { size: 12, bold: true, color: ivory, width: 200 });
    write("GUIA DE VIAGEM", margin + 255, 31, { size: 9, bold: true, color: gold, width: width - 255, align: "right" });
    ruleAt(margin, margin + width, 62, gold);
    ruleAt(margin, margin + 38, coverBand + 26, gold);
    write("ITINERÁRIO  /  " + itinerary.days.length + " DIAS", margin + 52, coverBand + 21, { size: 9, bold: true, color: gold });
    let cursor = write(title, margin, coverBand + 48, { size: titleSize, font: titleFont, color: ivory }) + 15;
    cursor = write(range, margin, cursor, { size: 13, bold: true, color: gold }) + 9;
    if (route) cursor = write(route, margin, cursor, { size: 10.5, color: ivory }) + 12;
    if (cursor + measure(coverBody, 11, width) < bottom) {
        write(coverBody, margin, cursor, { color: ivory });
    } else if (coverBody) {
        addPage("APRESENTAÇÃO");
        heading("A tua viagem", coverBody);
    }

    addPage("CIRCUITO");
    heading("A viagem num relance");
    const { groups, hotels, transfers } = guideSections(itinerary, stays, transitDates);
    for (const group of groups) {
        const dates = [...new Set([group.from, group.to].filter(Boolean))].map(value => dateLabel(value)).join(" – ");
        card(dates || "PERCURSO", group.base || "Etapa da viagem", group.days.join(" · "));
    }

    if (stays.length) {
        if (y + 230 > bottom) addPage("ALOJAMENTO");
        else { y += 14; section = "ALOJAMENTO"; }
        heading("Onde vais ficar", "Alojamentos identificados no documento da viagem.");
        for (const stay of hotels) {
            const { nights } = stay;
            card("ALOJAMENTO", stay.nome, ["Entrada " + dateLabel(stay.entrada), "Saída " + dateLabel(stay.saida),
                nights > 0 ? nights + (nights === 1 ? " noite" : " noites") : ""].filter(Boolean).join("  ·  "));
        }
    }

    if (transfers.length) {
        if (y + 230 > bottom) addPage("TRANSPORTES");
        else { y += 14; section = "TRANSPORTES"; }
        heading("De etapa em etapa", "Consulta os bilhetes para confirmar os horários e as ligações previstas.");
        for (const day of transfers) {
            const date = dateLabel(day.date);
            if (day.logistics) card(date, day.base || day.title, day.logistics);
            for (const segment of day.transports ?? []) card(date, segment.route, transportDetails(segment), teal);
        }
    }

    for (const [index, day] of itinerary.days.entries()) {
        const { isTransfer, periods, highlights } = editorialDay(day, transitDates);
        const kind = isTransfer ? "DIA DE TRANSFERÊNCIA" : "ROTEIRO DO DIA";
        const daySection = "DIA " + String(day.number).padStart(2, "0") + "  /  " + kind;
        // A short overflow should not leave most of its page empty before the next day.
        // On these shared continuation pages the generic running header covers both days.
        if (dayContinuation && y <= 280) {
            y += 17;
            ruleAt(margin, margin + width, y, orange);
            y += 15;
            section = daySection;
            dayContinuation = false;
        } else {
            addPage(daySection);
        }
        const dayTitle = day.title || day.base || "Dia " + day.number;
        const dayTitleSize = measure(dayTitle, 43, width, false, "Editorial") > 104 ? 34 : 43;
        y = write(["Dia " + String(day.number).padStart(2, "0"), dateLabel(day.date, longDate), kind].filter(Boolean).join("  /  ").toLocaleUpperCase("pt-PT"),
            margin, y, { size: 9, bold: true, color: orange }) + 8;
        y = write(dayTitle, margin, y, { size: dayTitleSize, font: "Editorial" }) + 7;
        if (day.base && day.base !== dayTitle) y = write(day.base, margin, y, { size: 12, color: muted }) + 8;

        const picture = images[index + 1];
        if (picture) {
            const activityCount = periods.reduce((count, period) => count + period.items.length, 0);
            const imageHeight = isTransfer ? 128 : activityCount >= 6 ? 150 : 195;
            if (showPhoto(picture, margin, y, width, imageHeight)) {
                y = write(picture.location, margin, y + imageHeight + 5, { size: 8, color: muted, align: "right" }) + 10;
            }
        }
        if (day.highlight) y = write(day.highlight, margin, y, { color: muted }) + 12;
        if (highlights.length) {
            const gap = 13;
            const col = (width - 30 - (highlights.length - 1) * gap) / highlights.length;
            const summary = Math.max(...highlights.map(value => measure(value, 10, col)));
            const height = 48 + summary;
            fit(height + 10);
            pdf.rect(margin, y, width, height).fill(navy);
            write("O DIA EM 30 SEGUNDOS", margin + 15, y + 10, { size: 9, bold: true, color: gold });
            highlights.forEach((value, i) => {
                const x = margin + 15 + i * (col + gap);
                write(String(i + 1).padStart(2, "0"), x, y + 26, { size: 10, bold: true, color: ivory, width: 30 });
                ruleAt(x + 24, x + col, y + 32, "#728A7C");
                write(value, x, y + 41, { size: 10, color: ivory, width: col });
            });
            y += height + 12;
        }

        // Put the connection first on transfer days. Keep names and status from the edited draft.
        if (isTransfer) {
            for (const segment of day.transports ?? []) card("TRANSPORTE", segment.route, transportDetails(segment), teal);
        }
        const groups = [...periods, ...(day.alternatives.length ? [{ label: "Alternativas", items: day.alternatives }] : [])];
        const itemHeight = (value: string, w: number) => {
            const { name, description } = activityParts(value);
            return measure(name, 11, w, true) + (description ? 2 + measure(description, 10.5, w) : 0) + 8;
        };
        function writeActivity(value: string, x: number, top: number, w: number) {
            const { name, description } = activityParts(value);
            let end = write(name, x, top, { size: 11, width: w, bold: true });
            if (description) end = write(description, x, end + 2, { size: 10.5, width: w, color: muted });
            return end + 8;
        }
        function writeGroupLabel(label: string, x: number, top: number, w: number) {
            ruleAt(x, x + w, top);
            return write(label.toLocaleUpperCase("pt-PT"), x, top + 8, { size: 9, color: orange, bold: true, width: w }) + 9;
        }
        const morning = groups[0]?.label === "Manhã" ? groups[0] : undefined;
        const afternoon = groups[1]?.label === "Tarde" ? groups[1] : undefined;
        const colWidth = (width - 26) / 2;
        const pairHeight = morning && afternoon ? 30 + Math.max(...[morning, afternoon].map(group =>
            group.items.reduce((height, item) => height + itemHeight(item, colWidth), 0))) : Infinity;
        let paired = false;
        // Rich visit days form two editorial columns if they fit; otherwise keep readable full-width flow.
        if (!isTransfer && morning && afternoon && y + pairHeight <= bottom) {
            const top = y;
            y = Math.max(...[morning, afternoon].map((group, i) => {
                const x = margin + i * (colWidth + 26);
                return group.items.reduce((at, item) => writeActivity(item, x, at, colWidth),
                    writeGroupLabel(group.label, x, top, colWidth));
            }));
            paired = true;
        }
        for (const group of groups.slice(paired ? 2 : 0)) {
            fit(28 + itemHeight(group.items[0], width));
            y = writeGroupLabel(group.label, margin, y, width);
            for (const [i, item] of group.items.entries()) {
                const height = itemHeight(item, width);
                if (i > 0 && y + height > bottom) {
                    addPage(section, bandBackground, true);
                    y = writeGroupLabel(group.label + " (continuação)", margin, y, width);
                }
                y = writeActivity(item, margin, y, width);
            }
        }
        const meals = [["ALMOÇO", day.lunch], ["LANCHE", day.snack], ["JANTAR", day.dinner]].flatMap(([label, meal]) =>
            typeof meal === "object" && meal ? [{ label: String(label), meal }] : []);
        for (let start = 0; start < meals.length; start += 2) {
            const row = meals.slice(start, start + 2);
            const column = row.length === 2 ? (width - 12) / 2 : width;
            const mealDetails = (meal: NonNullable<typeof day.lunch>) => [meal.porque, meal.morada, meal.preco].filter(Boolean).join(" · ");
            const mapLabel = (name: string) => name + " no Google Maps";
            const height = Math.max(...row.map(({ meal }) => 49 + measure(meal.nome, 11, column - 28, true)
                + measure(mealDetails(meal), 10, column - 28)
                + (meal.maps ? measure(mapLabel(meal.nome), 9, column - 28) : 0)));
            fit(height + 14);
            for (const [mealIndex, { label, meal }] of row.entries()) {
                const x = margin + mealIndex * (column + 12);
                const opts = { width: column - 28 };
                pdf.rect(x, y, column, height).fillAndStroke("#FFF9F0", rule);
                const nameTop = write(label, x + 14, y + 11, { ...opts, size: 9, bold: true, color: orange }) + 3;
                const detailsTop = write(meal.nome, x + 14, nameTop, { ...opts, bold: true }) + 3;
                const linkTop = write(mealDetails(meal), x + 14, detailsTop, { ...opts, size: 10, color: muted }) + 4;
                if (meal.maps) write(mapLabel(meal.nome), x + 14, linkTop, { ...opts, size: 9, color: orange, link: meal.maps });
            }
            y += height + 8;
        }
        if (!isTransfer) {
            for (const segment of day.transports ?? []) card("TRANSPORTE", segment.route, transportDetails(segment), teal);
        }
        if (day.logistics) {
            const height = measure(day.logistics, 10, width - 28) + 33;
            fit(height);
            pdf.roundedRect(margin, y, width, height, 9).fill(teal);
            const top = write("LOGÍSTICA", margin + 14, y + 10, { size: 9, bold: true, color: orange }) + 3;
            y = write(day.logistics, margin + 14, top, { size: 10, width: width - 28 }) + 8;
        }
    }

    if (itinerary.tips.length || usedPhotos.size) {
        addPage("INFORMAÇÕES PRÁTICAS");
        if (itinerary.tips.length) {
            heading("Antes de partir");
            for (const tip of itinerary.tips) {
                fit(measure(tip, 11, width - 14) + 12);
                write("•", margin, y, { size: 11, color: orange });
                y = write(tip, margin + 14, y, { width: width - 14 }) + 11;
            }
        }
        if (usedPhotos.size) {
            fit(75);
            heading("Créditos das fotografias");
            for (const photo of usedPhotos.values()) {
                const credit = [photo.location, photo.author].filter(Boolean).join(" · ");
                fit(measure(credit, 10, width) + 30);
                y = write(credit, margin, y, { size: 10, color: muted, link: photo.source }) + 2;
                y = write(photo.license, margin, y, { size: 9, color: "#174C73", link: photo.licenseUrl }) + 9;
            }
        }
    }
    pdf.end();
    return result;
}
