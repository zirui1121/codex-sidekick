"""Build the optional, standalone candidate chooser. No network or user data."""
from base64 import b64encode
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
source = (here / 'issues.html').read_text(encoding='utf8')
asset = '../skin/ocean.webp'
assert source.count(asset) == 1
encoded = b64encode((here / asset).read_bytes()).decode('ascii')
out = (Path(sys.argv[1]) if len(sys.argv) > 1 else here.parent / 'release') / 'Lumi-GitHub.html'
out.parent.mkdir(parents=True,exist_ok=True)
out.write_text(source.replace(asset, 'data:image/webp;base64,' + encoded), encoding='utf8', newline='\n')
print('Built',out.name,out.stat().st_size,'bytes')
