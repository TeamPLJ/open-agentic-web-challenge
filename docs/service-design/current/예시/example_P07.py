"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if x.get('formId')=='Y1' and x.get('verified') and not x.get('directOnly'):
        import re
        a=x.get('answers',{})
        bad=[]
        stamp=a.get('timeRange')
        if stamp:
            if not isinstance(stamp,str) or not re.fullmatch('[0-9]{2,}:[0-5][0-9]',stamp):bad.append('timeRange')
            elif x.get('duration') is not None and 60*int(stamp[:-3])+int(stamp[-2:])>=x['duration']:bad.append('timeRange')
        if x.get('type')=='SYNTHETIC' and str(a.get('change','')).strip() in ('모름','미확인'):bad.append('change')
        if bad:return dict(state='INVALID',missing=bad,target='VIDEO/'+x['postId'],write=False)

    import re
    if x['directOnly']:return {'state':'GUIDANCE','write':False}
    if not x['verified'] or set(x['answers'])-set(x['fields']):return {'state':'INVALID','write':False}
    if not x.get('service') or x['service']!={'F1':'PROFILE','F2':'PROFILE','I1':'PHOTO','I2':'PHOTO','Y1':'VIDEO'}.get(x['formId']):return {'state':'INVALID','write':False}
    required={'F1':['capacity','kind','consent','ageAtCreation'],'F2':['displayName','profile','capacity'],'I1':['subject','relationship','position'],'I2':['profile','userName','capacity'],'Y1':['capacity','description','position','medium']+(['change'] if x['type']=='SYNTHETIC' else [])+['timeRange']}
    if x['fields']!=required.get(x['formId']) or x['type'] not in (['IMPERSONATION'] if x['formId'] in ('I2','F2') else ['NCII','SYNTHETIC']):return {'state':'INVALID','write':False}
    a=x['answers']
    missing=[k for k in x['fields'] if k not in a or a[k] is None or isinstance(a[k],str) and not a[k].strip()]
    if missing:return dict(state='NEED_INPUT',missing=missing,target=x['service']+'/'+x['postId'],write=False)
    if not isinstance(x.get('issued'),str) or not x['issued'].strip() or not isinstance(x.get('postId'),str) or not x['postId'].isascii() or not x['postId'].isdigit():return {'state':'INVALID','write':False}
    if any(not isinstance(v,str) for k,v in a.items() if k!='consent'):return {'state':'INVALID','write':False}
    if x['formId']=='I1' and (a['subject'],a['relationship'],a['position'])!=('SELF','SELF','PHOTO'):return {'state':'INVALID','write':False}
    if x['formId']=='Y1' and (a['position']!='VIDEO' or a['medium'] not in ('IMAGE','VOICE') or not re.fullmatch(r'[0-9]{2,}:[0-5][0-9]',a['timeRange'])):return {'state':'INVALID','write':False}
    if 'consent' in a and a['consent'] is not False:return {'state':'GUIDANCE','write':False}
    if any(k in a and a[k]!=v for k,v in [('capacity','SELF'),('kind',x['type']),('ageAtCreation','ADULT'),('profile',x['postId'])]):return {'state':'INVALID','write':False}
    return dict(postId=x['postId'],formId=x['formId'],category=x['type'],requestId=x['issued'])
