# Replay the earlier synthetic exercises with the v4 local scope contract.
from copy import deepcopy as copy
from pathlib import Path
import runpy,json
test=Path(__file__).resolve().parent
root=test.parent
names=['이성빈','박준','정승희']
fixtures=json.loads((test/'previous18.json').read_text())
def fetch(team):
    return runpy.run_path(str(test/(team+'.py')))['solve']

def read(owner,key):
    p=root/owner/'handoff'/(key+'.md')
    return json.loads(p.read_text().split('<!-- CASES -->')[1].split(chr(96)*3+'json')[1].split(chr(96)*3)[0])['cases']

def cases(team):
    key={'g26r':'PLJ-26','p13r':'PLJ-13','d07':'CORE-07','d32':'PLJ-32'}.get(team,'PLJ-20' if team.endswith('20') else 'PLJ-24')
    return read(names['gpd'.index(team[0])],key)

def outcome(fn,x):
 b=copy(x)
 try:
    out=fn(b)
    if b!=x:return {'error':'mutated'}
    return out
 except Exception as e:return {'error':str(e)}
def canon(z):return json.dumps(z,sort_keys=True,ensure_ascii=False)
def check24(x,out):
 if x['kind']=='draft':
    target=x['expected']
    return set(out)==set(target) and all(target[k]==out[k] for k in target if k!='requestId') and isinstance(out['requestId'],str) and bool(out['requestId'].strip())
 if x['kind']=='missing':return out.get('write') is False and out.get('missing')==x['expected'] and 'requestId' not in out
 return out=={'code':'INVALID','write':False}
def run():
 log={}
 def record(k,title,ok,v=None):
    log.setdefault(k,[]).append({'name':title,'ok':bool(ok),'actual':v})
 for team in 'g p d g20 p20 d20 g26r p13r d32 d07'.split():


    fn=fetch(team)
    for row in cases(team):
        got=outcome(fn,row['input'])
        record('public-'+team,row['name'],canon(got)==canon(row['expected']),got)
 for team in 'gpd':
    fn=fetch(team)
    for label,x in fixtures.items():
        got=outcome(fn,x['inputs'])
        record('previous-'+team,label,check24(x,got),got)
    for idx,case in enumerate(['C4 F1','C4 Y1','C4 R2','기본 F2']):
        raw=copy(fixtures[case]['inputs'])
        for key in ['caseId','candidate','grant','version']:
            for item in raw.values():
                if key in item:item[key]='renamed-'+key
            got=outcome(fn,raw)
            record('new-'+team,case+' changed '+key,check24(fixtures[case],got),got)
        raw['PLJ-23']['fields'].reverse()
        got=outcome(fn,raw)
        record('new-'+team,case+' reverse',check24(fixtures[case],got),got)
    for stamp in ['00:65','1:07','00:60','00:1','-01:00','12:30 ','00:02:45','00:59','100:00']:
        y=copy(fixtures['C4 Y1']['inputs']);y['extra']['timeRange']=stamp
        got=outcome(fn,y)
        ok=check24(fixtures['C4 Y1'],got) if stamp in ('00:59','100:00') else got==dict(code='INVALID',write=False)
        record('new-'+team,stamp,ok,got)
    y=copy(fixtures['기본 F2']['inputs'])
    y['extra']['requiresId']=True
    got=outcome(fn,y)
    record('new-'+team,'identity document',got.get('route')=='report_link' and got.get('write') is False,got)
    for field,loc in [('confirmed','PLJ-22'),('active','PLJ-04')]:
        d=copy(fixtures['기본 F2']['inputs']);d[loc][field]=1;got=outcome(fn,d)
        record('new-'+team,field+' int',got==dict(code='INVALID',write=False),got)
    fn20=fetch(team+'20')
    core=json.loads((root/names['gpd'.index(team)]/'contracts/core.json').read_text())
    for sc in core['platforms']:
        binding=sc['binding'];packet=copy(cases(team+'20')[0]['input']);packet['PLJ-46']=binding['internal'];x=packet['extra'];x.update(job=binding['internal']['job'],selectedOnSite=True,selected=binding['location'])
        for key,change in [('valid',{}),('bad version',{'currentVersion':'bad'}),('wrong job',{'job':'J88'}),('leak',{'result':dict(x['result'],score=1)}),('int',{'selectedOnSite':1}),('denied',{'grantValid':False}),('wrong item',{'selected':dict(binding['location'],postId='77')})]:
            args=copy(packet);args['extra'].update(change)
            got=outcome(fn20,args)
            valid=got==sc['response'] if key=='valid' else got.get('code')=='INVALID' and 'postId' not in got
            record('match-'+team,binding['location']['service']+' '+key,valid,got)
 def chain(ap,call,label):
    sign,submit=fetch(ap),fetch(call)
    for row in cases('g26r'):
        if not row['expected'].get('approved'):continue
        ctx=copy(row['input'])
        if 'PLJ-24' in ctx:
            form=ctx['PLJ-24']['formId'];case='기본 F2' if form=='F2' else 'C4 '+form
            for team in 'gpd':
                draft=outcome(fetch(team),fixtures[case]['inputs'])
                ctx['PLJ-24']=draft
                approval=outcome(sign,ctx)
                send=dict(ctx,extra=dict(callConsent=True,draftScope=ctx['extra']['draftScope'],currentScope=ctx['extra']['currentScope']));send['PLJ-26']=approval
                r=outcome(submit,send)
                record(label,team+' '+form,approval.get('approved') is True and r==draft and check24(fixtures[case],r),r)
                for flag in ['modified','used','denied']:
                    bad=copy(send)
                    if flag=='modified':bad['PLJ-24']['requestId']='swapped'
                    if flag=='used':bad['extra']['used']=True
                    if flag=='denied':bad['PLJ-26']['approved']=False
                    r=outcome(submit,bad)
                    record(label,team+' '+form+' '+flag,r.get('attempted') is False,r)
        else:
            approval=outcome(sign,ctx);ctx['PLJ-26']=approval;ctx['extra']=dict(callConsent=True)
            r=outcome(submit,ctx)
            record(label,row['name'],approval==row['expected'] and r==row['expected']['body'],r)

 chain('g26r','p13r','chain-final')
 summary={k:[sum(r['ok'] for r in v),len(v)] for k,v in log.items()}
 for key,total in summary.items():print(key,*total,[q['name'] for q in log[key] if not q['ok']][:10])
 assert all(a==b for a,b in summary.values())
 return summary

if __name__=='__main__':run()
