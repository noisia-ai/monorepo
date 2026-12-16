type Service="studio"|"worker";
type Variables=Record<string,string|undefined>;
type Requirement={feature:string;names:string[]};
export function runtimeRequirements(service:Service, env:Variables):Requirement[];
export function validateRuntime(service:Service, env:Variables):Requirement[];
export function checkStartup(service:Service, env:Variables):void;
