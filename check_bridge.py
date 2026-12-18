import json,os,pathlib,subprocess
cache=pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home()/'.codex')/'plugins/cache/lumi-local/codex-lumi'
mcp=json.loads((cache/'3.0.0/.mcp.json').read_bytes())['mcpServers']['lumi']
queries=[('initialize',{'protocolVersion':'2025-06-18'}),('tools/list',{}),('tools/call',{'name':'lumi_summary','arguments':{'period':'7'}})]
buf=''.join(json.dumps(dict(method=m,params=p,id=i,jsonrpc='2.0'))+'\n' for i,(m,p) in enumerate(queries))
out=subprocess.check_output([mcp['command'],*mcp['args']],input=buf.encode('utf8'),timeout=15)
rows=[json.loads(i)['result'] for i in out.splitlines()]
print(rows[0], [t['name'] for t in rows[1]['tools']]); print(rows[2])
assert rows[0]['serverInfo']['version']=='3.0.0' and 'workspace' in rows[1]['tools'][1]['inputSchema']['properties']['view']['enum']
assert not rows[2]['isError'] and json.loads(rows[2]['content'][0]['text'])['complete']
