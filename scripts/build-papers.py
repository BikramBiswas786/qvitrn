#!/usr/bin/env python3
"""Build the guidebook and the whitepaper PDFs. No private keys."""

from __future__ import annotations

import os
from pathlib import Path

from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image,
    KeepTogether,
    ListFlowable,
    ListItem,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
)

from guidebook_body import blocks as guidebook_blocks
from whitepaper_body import blocks as whitepaper_blocks

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "papers"
PAGE = A4


def esc(text: str) -> str:
    return (
        text.replace("&", "&#38;")
        .replace("<", "&#60;")
        .replace(">", "&#62;")
    )


def styles():
    base = ParagraphStyle(
        "body",
        fontName="Times-Roman",
        fontSize=11,
        leading=15,
        alignment=TA_JUSTIFY,
        spaceAfter=8,
    )
    return {
        "h1": ParagraphStyle(
            "h1",
            fontName="Times-Bold",
            fontSize=15,
            leading=19,
            spaceBefore=12,
            spaceAfter=8,
        ),
        "h2": ParagraphStyle(
            "h2",
            fontName="Times-Bold",
            fontSize=12.5,
            leading=16,
            spaceBefore=10,
            spaceAfter=6,
        ),
        "body": base,
        "li": ParagraphStyle("li", parent=base, leftIndent=0, spaceAfter=3),
        "cover": ParagraphStyle(
            "cover",
            fontName="Times-Bold",
            fontSize=22,
            leading=26,
            spaceAfter=10,
        ),
        "sub": ParagraphStyle(
            "sub",
            fontName="Times-Italic",
            fontSize=12,
            leading=16,
            spaceAfter=8,
        ),
        "eq": ParagraphStyle(
            "eq",
            fontName="Courier",
            fontSize=10,
            leading=13,
            alignment=TA_CENTER,
            spaceBefore=6,
            spaceAfter=6,
        ),
        "caption": ParagraphStyle(
            "caption",
            fontName="Times-Italic",
            fontSize=9.5,
            leading=12,
            alignment=TA_CENTER,
            spaceAfter=10,
        ),
    }


def draw_footer(canvas, doc, label):
    canvas.saveState()
    canvas.setFont("Times-Roman", 8)
    canvas.drawString(18 * mm, 10 * mm, label)
    canvas.drawRightString(PAGE[0] - 18 * mm, 10 * mm, str(doc.page))
    canvas.restoreState()


def render(path: Path, footer: str, blocks):
    s = styles()
    doc = SimpleDocTemplate(
        str(path),
        pagesize=PAGE,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
        title=footer,
    )
    story = []
    bullets = []

    def flush():
        nonlocal bullets
        if not bullets:
            return
        story.append(
            ListFlowable(
                [ListItem(Paragraph(esc(item), s["li"])) for item in bullets],
                bulletType="bullet",
                start="•",
                leftIndent=12,
                bulletFontName="Times-Roman",
                bulletFontSize=11,
                spaceAfter=8,
            )
        )
        bullets = []

    for kind, text in blocks:
        if kind == "li":
            bullets.append(text)
            continue
        flush()
        if kind == "break":
            story.append(PageBreak())
        elif kind == "cover":
            story.append(Paragraph(esc(text), s["cover"]))
        elif kind == "sub":
            story.append(Paragraph(esc(text), s["sub"]))
        elif kind == "h1":
            story.append(Paragraph(esc(text), s["h1"]))
        elif kind == "h2":
            story.append(Paragraph(esc(text), s["h2"]))
        elif kind == "gap":
            story.append(Spacer(1, 8))
        elif kind == "eq":
            story.append(Paragraph(esc(text), s["eq"]))
        elif kind == "img":
            img_path = ROOT / text
            if img_path.exists():
                img = Image(str(img_path))
                # fit width
                max_w = PAGE[0] - 36 * mm
                if img.imageWidth > max_w:
                    scale = max_w / float(img.imageWidth)
                    img.drawWidth = max_w
                    img.drawHeight = img.imageHeight * scale
                story.append(Spacer(1, 6))
                story.append(img)
            else:
                story.append(Paragraph(esc(f"[missing figure: {text}]"), s["body"]))
        elif kind == "caption":
            story.append(Paragraph(esc(text), s["caption"]))
        else:
            story.append(Paragraph(esc(text), s["body"]))
    flush()
    doc.build(
        story,
        onFirstPage=lambda c, d: draw_footer(c, d, footer),
        onLaterPages=lambda c, d: draw_footer(c, d, footer),
    )


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    guide_path = OUT / "guidebook.pdf"
    white_path = OUT / "whitepaper.pdf"
    render(guide_path, "Q-VITRN guidebook", guidebook_blocks())
    render(white_path, "Q-VITRN whitepaper", whitepaper_blocks())
    print(f"wrote {guide_path}")
    print(f"wrote {white_path}")


if __name__ == "__main__":
    main()
