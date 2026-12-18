"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    fields={'get_post_public':{'service','postId'},'lookup_profile':{'alias'},'match_past':{'ref'},'report_status':{'requestId'}}
    purpose={'get_post_public':'PUBLIC','lookup_profile':'ACCOUNT','match_past':'FACE_PAST','report_status':'STATUS'}.get(x['action'])
    stop={'state':'STOP','calls':0}
    g=x.get('grantRecord') or {}
    if not all(x.get(k) for k in ('active','manifest','discovery','execute','bound','ready')) or set(x['args'])!=fields.get(x['action']):return stop
    if not all(isinstance(z,str) and z.strip() for z in x['args'].values()):return stop
    if not g.get('active') or not g.get('grant') or not x.get('caseId') or g.get('caseId')!=x['caseId'] or x.get('site') not in g.get('sites',[]) or purpose not in g.get('purposes',[]):return stop
    import re
    if purpose=='PUBLIC' and (x['args']['service'] not in {'SOCIAL':['PROFILE','PHOTO'],'VIDEO':['VIDEO']}.get(x['site'],[]) or not re.fullmatch('[0-9]+',x['args']['postId'])):return stop
    if purpose=='ACCOUNT' and not re.fullmatch('[A-Za-z0-9_.]{1,40}',x['args']['alias']):return stop
    if purpose=='STATUS':
        if g['purposes']!=['STATUS'] or g.get('requestIds')!=[x['args']['requestId']] or g['sites']!=[x['site']] or x.get('statusReads')!=1 or 'spent' not in x or g['grant'] in x['spent']:return stop
        return dict(args=x['args'],remaining=x['remaining'],statusReads=0,spent=x['spent']+[g['grant']],calls=1)
    if x.get('restored') is not False or x['remaining']<1 or 'STATUS' in g['purposes']:return stop
    return dict(args=x['args'],remaining=x['remaining']-1,calls=1)
