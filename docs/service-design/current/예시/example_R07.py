"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    if any(k not in {'alias','postId','service','ref','requestId','category','formId','kind'} or not isinstance(v,str) for k,v in x['args'].items()):return {'state':'STOP','calls':0}
    if any(not value.strip() for value in x['args'].values()):return {'state':'STOP','calls':0}
    if 'service' in x['args'] and x['args']['service'] not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x['network'],[]):return {'state':'STOP','calls':0}
    if 'postId' in x['args'] and not (x['args']['postId'].isascii() and x['args']['postId'].isdigit()):return {'state':'STOP','calls':0}
    if 'alias' in x['args']:
        import re
        if not re.fullmatch(r'[A-Za-z0-9_.]{1,40}',x['args']['alias']):return {'state':'STOP','calls':0}
    if any(token and token in v for v in x['args'].values() for token in x.get('privateMarkers',[])):return {'state':'STOP','calls':0}
    if x['network']!=x['permitted'] or x['freeText'] or set(x['args'])-set(x['fields']) or '*' in x['fields']:return {'state':'STOP','calls':0}
    return dict(args=x['args'])
