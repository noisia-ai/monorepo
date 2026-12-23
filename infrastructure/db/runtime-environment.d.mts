type Service="studio"|"worker";
type Variables=Record<string,string|undefined>;
type Requirement={feature:string;names:string[]};
export function runtimeRequirements(service:Service, env:Variables, activeProviders?:readonly string[]):Requirement[];
export function validateRuntime(service:Service, env:Variables, activeProviders?:readonly string[]):Requirement[];
export function checkStartup(service:Service, env:Variables):void;
export function checkConnectorStartup(env:Variables, database:{
  query(sql:string):Promise<{rows:{provider:string}[]}>;
}):Promise<boolean>;
