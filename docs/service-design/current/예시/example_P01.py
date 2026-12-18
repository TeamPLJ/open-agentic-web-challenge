"""가상 입력에 대한 계약 시험용 예시입니다.
이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다. 명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다. 세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다."""
from copy import deepcopy
def solve(x):
    if not x['allowed'] or not x['synthetic']:return dict(state='HOLD',rows=[],**({'previewRef':None} if 'preview' in x else {}))
    if 'attachment' in x:
        media=x['attachment']
        if x.get('role')!='AUTHOR' or not isinstance(media,dict) or set(media)!={'service','postId','version','fixture'} or media.get('fixture') not in x.get('allowedFixtures',[]) or not isinstance(media.get('postId'),str) or not media['postId'].isascii() or not media['postId'].isdigit() or media.get('version')!=1 or media.get('service') not in {'SOCIAL':['PHOTO','PROFILE'],'VIDEO':['VIDEO']}.get(x.get('site'),[]):return dict(state='HOLD',rows=[])
        if any((r['service'],r['postId'])==(media['service'],media['postId']) for r in x['rows']):return dict(state='HOLD',rows=[])
        author=x.get('authorSession',{})
        if not author.get('account') or author.get('site')!=x.get('site') or not author.get('alias'):return dict(state='HOLD',rows=[])
        row=dict(media,alias=author['alias'],author=author['account'])
        for k in ('bio','displayName','duration'):
            if k in x:row[k]=x[k]
        return dict(rows=x['rows']+[row])
    if 'preview' in x:
        key=x['preview']
        hits=[r for r in x['rows'] if all(r.get(k)==key.get(k) for k in ('service','postId','version'))]
        if len(hits)!=1 or key.get('service') not in ('PROFILE','PHOTO','VIDEO'):return dict(rows=[],previewRef=None)
        return dict(rows=hits,previewRef='/preview/'+key['service']+'/'+key['postId']+'/'+str(key['version']))
    return {'rows':x['rows']}
