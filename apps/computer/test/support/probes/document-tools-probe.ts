export const documentToolsProbe = `
const computerFilesModule = '/app/src/files/files.ts';
const { workspaceProcess } = await import(computerFilesModule);

const shellFlag = process.argv[1];
const interpreter = process.argv[2];
const python = \`
from pathlib import Path
from pptx import Presentation
from PIL import Image
from openpyxl import Workbook

assert Image.new('RGB', (1, 1)).size == (1, 1)
assert Workbook().active.title == 'Sheet'
folder = Path('/workspace/artifacts')
folder.mkdir(exist_ok=True)
path = folder / 'introduction.pptx'
deck = Presentation()
slide = deck.slides.add_slide(deck.slide_layouts[0])
slide.shapes.title.text = 'Meet Aster'
deck.save(path)
opened = Presentation(path)
assert opened.slides[0].shapes.title.text == 'Meet Aster'
print(f'Deck opened: {len(opened.slides)} slide')
\`;
const command = \`\${interpreter} - <<'PYTHON'\\n\${python}\\nPYTHON\`;
const argv = ['/bin/bash', shellFlag, command];
process.setgroups([]);
process.setgid(1000);
process.setuid(1000);
const result = await workspaceProcess(argv, Buffer.alloc(0));
const report = { exitCode: result.exitCode, text: result.output.toString() };
process.stdout.write(JSON.stringify(report));
`;
