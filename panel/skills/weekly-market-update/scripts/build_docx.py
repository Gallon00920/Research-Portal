"""Weekly Market Update (中文分析版) docx builder.

Encodes the house styling locked to Weekly_Market_Update_202611_Week4.docx.
Import and call the helpers; do not restyle by hand.

Usage sketch:

    from build_docx import Doc, seg
    d = Doc(date_str="29 Nov, 2026", yyyymm="202611", week=5)      # no meta line
    d.h1("1. Things We Should Know")
    d.twsk(seg("**Q3 的强是宏观与微观双重确认的，12 月加息 25bp 没有悬念。**Q3 GDP 上修 0.9pp "
               "至 4.3% q/q saar{{（Barclays US Outlook, 11/27）}}——……（详见 2.1、2.4）"))
    d.h1("2. Macro：数据越强、加息越稳，隐忧是 Q4 已在降速")       # name + key highlight
    d.h2("2.1 Q3 的强是实打实的：宏观上修与企业财报互相印证")
    d.body(seg("**GDP 的上修幅度足以改变全年数字。**Q3 GDP 再上修 0.9pp 至 4.3% q/q saar"
               "{{（Barclays US Outlook, 11/27）}}——这给了 Fed 加息的底气……"))
    d.chart("/tmp/crops/m1.png",
            "左：Q3 PDFP 升至 5.8%；右：10 月实际消费转平——Q3 很强，但 Q4 的起点在降速。"
            "资料来源：Barclays US Outlook, 2026/11/27, Figures 1–2")
    d.chart("/tmp/crops/c4.png", "……", width_in=5.4)                # narrow single chart
    d.save("/mnt/user-data/outputs/Weekly_Market_Update_202611_Week5.docx")

seg() markup: **bold topic sentence** and {{（citation）}}; everything else is regular 9pt.
Every body paragraph and every TWSK bullet must START with a **bold** topic sentence.
d.body / d.twsk also accept raw segment lists: (text, None | "bold" | "cite").
"""
import re

from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn

NAVY_H1 = RGBColor(0x1C, 0x36, 0x60)
NAVY_H2 = RGBColor(0x00, 0x1F, 0x5F)
GRAY = RGBColor(0x5A, 0x6B, 0x7B)
LATIN = "Calibri Light"
EA = "DengXian"
CONTENT_WIDTH_IN = 7.0  # 8.5" page - 2 x 0.75" margins


def _font(run, size, bold=False, italic=False, color=None):
    f = run.font
    f.name = LATIN
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.get_or_add_rFonts()
    rfonts.set(qn("w:eastAsia"), EA)
    f.size = Pt(size)
    f.bold = bold
    f.italic = italic
    if color is not None:
        f.color.rgb = color

def seg(text):
    """'**topic sentence**facts{{（Broker, M/D）}}——interpretation' -> run segments."""
    out = []
    for part in re.split(r"(\*\*.+?\*\*|\{\{.+?\}\})", text):
        if not part:
            continue
        if part.startswith("**"):
            out.append((part[2:-2], "bold"))
        elif part.startswith("{{"):
            out.append((part[2:-2], "cite"))
        else:
            out.append((part, None))
    return out


class Doc:
    def __init__(self, date_str, yyyymm, week, meta=""):
        self.d = Document()
        s = self.d.sections[0]
        s.page_width, s.page_height = Inches(8.5), Inches(11)
        s.left_margin = s.right_margin = Inches(0.75)
        s.top_margin = s.bottom_margin = Inches(0.69)
        # title line: "Weekly Market Update" <tab> date
        p = self.d.add_paragraph()
        _font(p.add_run("Weekly Market Update"), 26, bold=True, color=NAVY_H1)
        _font(p.add_run("\t" + date_str), 11, color=NAVY_H1)
        # subtitle
        p = self.d.add_paragraph()
        _font(p.add_run(f"{yyyymm} Week {week} — Macro · Credit · Private Credit，中文分析版"),
              12, color=NAVY_H1)
        # meta line — retired in the Week 4 template; only written if a caller passes one
        if meta:
            p = self.d.add_paragraph()
            p.paragraph_format.space_after = Pt(10)
            _font(p.add_run(meta), 8.5, color=GRAY)

    def h1(self, text):
        p = self.d.add_paragraph(style="Heading 1")
        p.paragraph_format.space_before = Pt(28)
        p.paragraph_format.space_after = Pt(8)
        _font(p.add_run(text), 20, bold=True, color=NAVY_H1)
        return p

    def h2(self, text):
        p = self.d.add_paragraph(style="Heading 2")
        p.paragraph_format.space_before = Pt(18)
        p.paragraph_format.space_after = Pt(6.5)
        _font(p.add_run(text), 16, bold=False, color=NAVY_H2)
        return p

    def body(self, segments):
        """segments: list of (text, style) with style in {None, "bold", "cite"}."""
        p = self.d.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.space_after = Pt(6)
        for text, style in segments:
            if style == "bold":
                _font(p.add_run(text), 9, bold=True)
            elif style == "cite":
                _font(p.add_run(text), 8.5, italic=True, color=GRAY)
            else:
                _font(p.add_run(text), 9)
        return p

    def twsk(self, segments):
        """One numbered Things-We-Should-Know bullet.
        segments: a str, or a list of (text, style) like body()."""
        p = self.d.add_paragraph(style="List Number")
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.space_after = Pt(5)
        if isinstance(segments, str):
            segments = [(segments, None)]
        for text, style in segments:
            if style == "bold":
                _font(p.add_run(text), 9, bold=True)
            elif style == "cite":
                _font(p.add_run(text), 8.5, italic=True, color=GRAY)
            else:
                _font(p.add_run(text), 9)
        return p

    def chart(self, image_path, caption, width_in=CONTENT_WIDTH_IN):
        p = self.d.add_paragraph()
        p.paragraph_format.space_before = Pt(4)
        p.add_run().add_picture(image_path, width=Inches(width_in))
        c = self.d.add_paragraph()
        c.paragraph_format.space_after = Pt(8)
        _font(c.add_run(caption), 8, italic=True, color=GRAY)
        return p

    def spread_table(self, groups, caption,
                     columns=("Spread (bp)", "Yield (%)", "MTD (%)", "QTD (%)", "YTD (%)",
                              "Spread chg YTD (bp)")):
        """LAST-RESORT credit spread table built from figures quoted in text, laid out like
        the GS Global Credit Trader performance table. Prefer cropping a broker's table
        with d.chart(); use this only when no report has one.

        groups: [("USD Corporate bonds", [("IG", [92, 6.01, -0.65, 1.57, -1.59, 14]),
                                          ("HY", [340, 8.51, None, None, 0.12, 74])]),
                 ("USD Leveraged Loans", [("Leveraged loan index", [451, 8.74, ...])])]
        Use None for a figure no report gives - the cell stays blank; never estimate.
        caption: headline levels + the source of each row.
        """
        from docx.enum.table import WD_TABLE_ALIGNMENT
        from docx.oxml import OxmlElement

        def shade(cell, hex_fill):
            tcPr = cell._element.get_or_add_tcPr()
            shd = OxmlElement("w:shd")
            shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto")
            shd.set(qn("w:fill"), hex_fill)
            tcPr.append(shd)

        def put(cell, text, bold=False, color=None, align=None):
            par = cell.paragraphs[0]
            par.paragraph_format.space_after = Pt(0)
            if align is not None:
                par.alignment = align
            _font(par.add_run(text), 8.5, bold=bold, color=color)

        ncol = 1 + len(columns)
        t = self.d.add_table(rows=1, cols=ncol)
        t.alignment = WD_TABLE_ALIGNMENT.CENTER
        white = RGBColor(0xFF, 0xFF, 0xFF)
        for i, name in enumerate(("Market",) + tuple(columns)):
            c = t.rows[0].cells[i]
            shade(c, "0B2F5B")
            put(c, name, bold=True, color=white, align=WD_ALIGN_PARAGRAPH.CENTER)
        for gname, rows in groups:
            r = t.add_row().cells
            merged = r[0].merge(r[-1])
            shade(merged, "D6E9F8")
            put(merged, gname, bold=True)
            for label, vals in rows:
                r = t.add_row().cells
                put(r[0], "   " + label)
                for i, v in enumerate(list(vals)[:len(columns)]):
                    put(r[i + 1], "" if v is None else str(v),
                        align=WD_ALIGN_PARAGRAPH.CENTER)
        t.columns[0].width = Inches(2.2)
        for row in t.rows:
            row.cells[0].width = Inches(2.2)
        c = self.d.add_paragraph()
        c.paragraph_format.space_before = Pt(4)
        c.paragraph_format.space_after = Pt(8)
        _font(c.add_run(caption), 8, italic=True, color=GRAY)
        return t

    def save(self, path):
        self.d.save(path)
        return path
