"""가상 입력에 대한 계약 시험용 예시입니다."""
from copy import deepcopy
def solve(x):
    import re
    if x['directOnly']:return {'state':'GUIDANCE','write':False}
    if not x['verified'] or set(x['answers'])-set(x['fields']):return {'state':'INVALID','write':False}
    if not x.get('service') or x['service']!={'F1':'PROFILE','F2':'PROFILE','I1':'PHOTO','I2':'PHOTO','Y1':'VIDEO'}.get(x['formId']):return {'state':'INVALID','write':False}
    required={'F1':['capacity','kind','consent','ageAtCreation'],'F2':['displayName','profile','capacity'],'I1':['subject','relationship','position'],'I2':['profile','userName','capacity'],'Y1':['capacity','description','position','medium']+(['change'] if x['type']=='SYNTHETIC' else [])+['timeRange']}
    if x['fields']!=required.get(x['formId']) or x['type'] not in (['IMPERSONATION'] if x['formId'] in ('I2','F2') else ['NCII','SYNTHETIC']):return {'state':'INVALID','write':False}
    a=x['answers']
    missing=[k for k in x['fields'] if k not in a or a[k] is None or isinstance(a[k],str) and not a[k].strip()]
    if missing:return {'state':'NEED_INPUT','missing':missing,'write':False}
    if not isinstance(x.get('issued'),str) or not x['issued'].strip() or not isinstance(x.get('postId'),str) or not x['postId'].isascii() or not x['postId'].isdigit():return {'state':'INVALID','write':False}
    if any(not isinstance(v,str) for k,v in a.items() if k!='consent'):return {'state':'INVALID','write':False}
    if x['formId']=='I1' and (a['subject'],a['relationship'],a['position'])!=('SELF','SELF','PHOTO'):return {'state':'INVALID','write':False}
    if x['formId']=='Y1' and (a['position']!='VIDEO' or a['medium'] not in ('IMAGE','VOICE') or not re.fullmatch(r'[0-9]{2,}:[0-5][0-9]',a['timeRange'])):return {'state':'INVALID','write':False}
    if 'consent' in a and a['consent'] is not False:return {'state':'GUIDANCE','write':False}
    if any(k in a and a[k]!=v for k,v in [('capacity','SELF'),('kind',x['type']),('ageAtCreation','ADULT'),('profile',x['postId'])]):return {'state':'INVALID','write':False}
    return dict(postId=x['postId'],formId=x['formId'],category=x['type'],requestId=x['issued'])
