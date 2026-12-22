"""Turns tests/video/results/*.json into one Excel file.   python3 tests/video/report.py OUT.xlsx"""
import json, glob, sys, datetime, os, re
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as L
from openpyxl.formatting.rule import CellIsRule
here = os.path.dirname(os.path.abspath(__file__)); notes = json.load(open(f'{here}/report-notes.json'))
TOOLS = ['Captions & Subtitles', 'Video Upscaler', 'FPS Booster', 'Video Face Blur', 'Video Background Remover', 'Video Background Blur', 'Auto Reframe', 'Video Noise Remover', 'Silence Remover', 'Video License Plate Blur', 'Subtitle Translator']
GROUPS = ['Does its job', 'Options', 'File types and sizes', 'Wrong or broken files', 'Big and long files', 'Unusual use', 'Browser and network', 'Phone and accessibility']
seen = {}
for f in sorted(glob.glob(f'{here}/results/*.json'), key=os.path.getmtime):
    for r in json.load(open(f)): seen[r['id']] = r
rows = sorted(seen.values(), key=lambda r: (TOOLS.index(r['tool']), GROUPS.index(r['group'])))
INK, G, R = 'FF14221B', PatternFill('solid', fgColor='FFD9F5E4'), PatternFill('solid', fgColor='FFFBD9D6'); head = PatternFill('solid', fgColor=INK)
line = Border(bottom=Side(style='thin', color='FFE2E5E3')); F = lambda **k: Font(name='Arial', size=k.pop('size', 10), **k); wrap = Alignment(wrap_text=True, vertical='top')
clean = lambda v: re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', str(v)); wb = Workbook()
def table(ws, top, names, widths):
    for i, (n, w) in enumerate(zip(names, widths), 1):
        c = ws.cell(top, i, n); c.font = F(bold=True, color='FFFFFFFF'); c.fill = head; c.alignment = Alignment(vertical='center', wrap_text=True); ws.column_dimensions[L(i)].width = w
    ws.row_dimensions[top].height = 24; ws.sheet_view.showGridLines = False
S = wb.active; S.title = 'Summary'; T = wb.create_sheet('Test cases'); last = len(rows) + 1
table(T, 1, ['No.', 'Tool', 'Group', 'Test case', 'File used', 'Expected', 'What happened', 'Result', 'Seconds'], [6, 25, 22, 42, 34, 36, 70, 9, 9])
for i, r in enumerate(rows, 2):
    for j, v in enumerate([i - 1, r['tool'], r['group'], r['test'], r.get('input') or 'See test case', r['expected'], r['actual'], r['status'].upper(), r['seconds']], 1):
        c = T.cell(i, j, clean(v) if isinstance(v, str) else v); c.font = F(); c.alignment = wrap; c.border = line
        if isinstance(v, str) and v[:1] in '=+-@': c.data_type = 's'
    T.cell(i, 9).number_format = '0.0'
T.freeze_panes = 'E2'; T.auto_filter.ref = f'A1:I{last}'
for ws, ref in ((T, f'H2:H{last}'),):
    ws.conditional_formatting.add(ref, CellIsRule(operator='equal', formula=['"PASS"'], fill=G)); ws.conditional_formatting.add(ref, CellIsRule(operator='equal', formula=['"FAIL"'], fill=R))
S['A1'] = 'Video tools: test results'; S['A1'].font = F(bold=True, size=16)
S['A2'] = f"All Free AI Tools · {datetime.date.today():%d %B %Y} · real Chromium with the real AI models, on a computer without a graphics chip"; S['A2'].font = F(color='FF5B6660')
table(S, 4, ['Tool', 'Test cases', 'Passed', 'Failed', 'Pass rate'], [34, 13, 11, 11, 11]); S.sheet_view.showGridLines = False
def line_of(ws, r, name, col):
    ws.cell(r, 1, name); q = f"'Test cases'!${col}$2:${col}${last}"; h = f"'Test cases'!$H$2:$H${last}"
    ws.cell(r, 2, f'=COUNTIFS({q},A{r})'); ws.cell(r, 3, f'=COUNTIFS({q},A{r},{h},"PASS")'); ws.cell(r, 4, f'=COUNTIFS({q},A{r},{h},"FAIL")'); ws.cell(r, 5, f'=IF(B{r}=0,"-",C{r}/B{r})').number_format = '0.0%'
    for c in ws[r][:5]: c.font = F(); c.border = line
def total(ws, r, a, b):
    ws.cell(r, 1, 'Total'); [ws.cell(r, i, f'=SUM({L(i)}{a}:{L(i)}{b})') for i in (2, 3, 4)]; ws.cell(r, 5, f'=IF(B{r}=0,"-",C{r}/B{r})').number_format = '0.0%'
    for c in ws[r][:5]: c.font = F(bold=True)
r = 5
for t in TOOLS: line_of(S, r, t, 'B'); r += 1
total(S, r, 5, r - 1); r += 2; table(S, r, ['Kind of test', 'Test cases', 'Passed', 'Failed', 'Pass rate'], [34, 13, 11, 11, 11]); a = r + 1; r += 1
for g in GROUPS: line_of(S, r, g, 'C'); r += 1
total(S, r, a, r - 1)
def notes_sheet(name, names, widths, data):
    ws = wb.create_sheet(name); table(ws, 1, names, widths)
    for i, d in enumerate(data, 2):
        for j, v in enumerate(d, 1): c = ws.cell(i, j, v); c.font = F(); c.alignment = wrap; c.border = line
    ws.freeze_panes = 'A2'; return ws
notes_sheet('Problems fixed', ['Tool', 'Problem found while testing', 'What was changed'], [30, 70, 70], notes['fixed'])
notes_sheet('Limits', ['Tool', 'What to know'], [30, 110], notes['limits'])
for ws in wb:
    ws.page_setup.orientation = 'landscape'; ws.page_setup.fitToWidth = 1; ws.page_setup.fitToHeight = 0; ws.sheet_properties.pageSetUpPr.fitToPage = True
wb.save(sys.argv[1]); print(len(rows), 'cases,', sum(x['status'] == 'fail' for x in rows), 'failed')
