import csv,json,re,sys
rows=list(csv.DictReader(open(sys.argv[1],encoding='utf-8-sig')))
tr={}
for r in rows:
    t=tr.setdefault(int(r['Trade number']),{})
    t['e' if r['Type'].startswith('Entry') else 'x']=r
T=[]
for n in sorted(tr):
    e,x=tr[n]['e'],tr[n]['x']; sig=e['Signal']; parts=sig.split(' | ')
    sl=float(re.search(r'\| SL ([0-9.]+)',sig).group(1)); keys=sig.split(' | K:')[1].split(';')
    ctx=re.search(r'H1(.) H4(.) D(.) ATR([0-9.]*)',sig); atr=float(ctx.group(4) or 0) or None
    q=int(x['Size (qty)']); pnl=float(x['Net PnL USD'])
    xs=x['Signal'].split()
    T.append(dict(n=n,s='L' if 'long' in e['Type'] else 'S',m='5m CISD' if 'CISD' in parts[0] else 'continuation',
      a=e['Date and time'],b=x['Date and time'],x=('TP' if 'TP' in xs[1] else xs[1]),q=q,p=pnl,
      mfe=float(x['Favorable excursion USD']),mae=float(x['Adverse excursion USD']),sl=sl,r=round(pnl/(sl*q*2),3),
      at=int(xs[0][1:]),pr=1 if 'zkušebně' in sig else 0,h1=ctx.group(1),h4=ctx.group(2),d=ctx.group(3),atr=atr,k=keys,
      px=float(e['Price USD'])))
json.dump(T,open('trades.json','w'),ensure_ascii=False)
open(sys.argv[2],'w',encoding='utf-8').write('// Vygenerováno z exportu TradingView (Deep Backtesting, 365 dní, MNQ1! 1m), 11. 12. 2026\nconst TRADES='+json.dumps(T,ensure_ascii=False,separators=(',',':'))+';\n')
print(len(T))
