"""Archive only the standalone source distribution, never test profiles or records."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys, hashlib

root = Path(__file__).resolve().parents[1]
files = """
README.md
Lumi-使用说明.md
Lumi-验证记录.md
Lumi-Deep-Blue.txt
bridge.py
build.ps1
check_bridge.py
watch.py
ideas/issues.html
ideas/render.py
client/desktop.cjs
client/books.cjs
client/limits.cjs
client/native_theme.py
client/paint.cjs
client/theme.json
client/transport.py
client/turns.cjs
launcher/Lumi.cs
launcher/lumi.ico
marketplace/.agents/plugins/marketplace.json
marketplace/plugins/codex-lumi/.codex-plugin/plugin.json
marketplace/plugins/codex-lumi/.mcp.json
marketplace/plugins/codex-lumi/skills/lumi/SKILL.md
setup/build.ps1
setup/Setup.cs
setup/Shortcuts.cs
skin/abyss.webp
skin/aurora.webp
skin/crystal.webp
skin/ocean.webp
skin/tide.webp
skin/environments.js
skin/gallery.cjs
skin/bundle.cjs
skin/dot.js
skin/dot.css
skin/chat.js
skin/tokens.js
skin/vocab.cjs
skin/clippings.js
skin/clippings.css
skin/notation.js
skin/reference.js
skin/compare.js
skin/figures.js
skin/figures.css
skin/rounds.js
skin/rounds.css
skin/extract.js
skin/katex.min.js
skin/conversation.css
skin/desk.css
skin/desk.js
skin/stream.js
skin/sidebar.js
skin/edge.js
skin/editor.js
skin/light.js
skin/panel.css
skin/panel.js
skin/panel.jpg
skin/reading.js
skin/runtime.js
skin/shell.css
stats/stats.py
stats/test_stats.py
tests/bundle.cjs
tests/desk.cjs
tests/desk.html
tests/stream.html
tests/clippings.html
tests/clippings.py
tests/clippings.cjs
tests/learning.cjs
tests/learning.py
tests/composer.py
tests/chat.py
tests/dot.html
tests/metrics.cjs
tests/stress.py
tests/vocab.py
tests/edge.html
tests/package.py
tests/source.py
""".split()

def bundle(out):
    assert len(files) == len(set(files))
    if out.suffix.lower() != '.zip' or out.is_symlink():
        raise ValueError('Choose a zip file')
    out.parent.mkdir(parents=True,exist_ok=True)
    with ZipFile(out, 'w', compression=ZIP_DEFLATED) as archive:
        for name in sorted(files):
            src = root / name
            assert src.resolve() == src and src.is_file()
            data = src.read_bytes()
            if src.suffix not in ('.ico','.webp','.jpg'):
                text=data.decode('utf-8-sig').replace('\\','/').casefold()
                for private in [root, Path.home()]:
                    assert private.as_posix().casefold() not in text, name
            info = ZipInfo(name, date_time=(2026,12,18,0,0,0))
            info.create_system=3
            info.external_attr=0o100644 << 16
            archive.writestr(info,data,compress_type=ZIP_DEFLATED,compresslevel=9)
    with ZipFile(out) as archive:
        assert archive.testzip() is None
        assert sorted(files)==archive.namelist()
        for name in files:
            assert archive.read(name)==(root/name).read_bytes()
    print('PASS', len(files), 'source entries', hashlib.sha256(out.read_bytes()).hexdigest())

if __name__=='__main__':
    bundle(Path(sys.argv[1]).absolute() if len(sys.argv)>1 else root/'release'/'Lumi-Source.zip')

