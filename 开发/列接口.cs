using System;using System.Reflection;using System.Linq;
class R{static void Main(string[] a){var m=Assembly.LoadFrom(a[0]).ManifestModule;for(int t=0x0A000001;t<0x0A000900;t++){MemberInfo x;try{x=m.ResolveMember(t);}catch(ArgumentException){break;}
var b=x as MethodBase;if(b==null||x.DeclaringType==null||!(x.DeclaringType.Namespace??"").StartsWith("System"))continue;
var ps=b.GetParameters().Select(p=>{var y=p.ParameterType;if(y.IsGenericParameter||y.ContainsGenericParameters)return "T";return y.Name;});
Console.WriteLine(x.DeclaringType.Name+"."+x.Name+"("+string.Join(",",ps.ToArray())+")");}}}
