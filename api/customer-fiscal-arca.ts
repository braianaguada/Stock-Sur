import { GatewayError } from "../server/arca/gateway";
import { handlePadronGateway } from "../server/arca/padron-gateway";
type ApiRequest={method?:string;body?:unknown;headers:Record<string,string|string[]|undefined>};
type ApiResponse={setHeader:(key:string,value:string)=>void;status:(status:number)=>ApiResponse;json:(body:unknown)=>void};
export default async function handler(request:ApiRequest,response:ApiResponse){
  response.setHeader("Cache-Control","no-store");
  if(request.method!=="POST"){response.setHeader("Allow","POST");return response.status(405).json({error:"Método no permitido."});}
  try{return response.status(200).json(await handlePadronGateway({body:request.body,authorization:typeof request.headers.authorization==="string"?request.headers.authorization:"",env:process.env}));}
  catch(error){return response.status(error instanceof GatewayError?error.status:503).json({ok:false,error:error instanceof GatewayError?error.message:"Padrón ARCA no disponible; perfil anterior conservado."});}
}
