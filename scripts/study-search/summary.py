import json,sys
def walk(n,i=0):
 if n.get('Subplan Name','').startswith(('SubPlan','InitPlan')):return
 if n['Actual Rows']*n['Actual Loops']>=800 or i<3:
  print(' '*i,n['Node Type'],n.get('Relation Name',n.get('CTE Name',n.get('Index Name',''))), n['Plan Rows'],n['Actual Rows'],n['Actual Loops'],n.get('Rows Removed by Filter',''),n.get('Temp Written Blocks',0))
 for v in n.get('Plans',[]):walk(v,i+1)
walk(json.load(open(sys.argv[1]))['Plan'])
