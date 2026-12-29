import { GatewayError, handleArcaGateway } from "../server/arca/gateway";
type ApiRequest={method?:string;body?:unknown;headers:Record<string,string|string[]|undefined>};
type ApiResponse={setHeader:(name:string,value:string)=>void;status:(status:number)=>ApiResponse;json:(body:unknown)=>void};

export default async function handler(request:ApiRequest,response:ApiResponse){
  response.setHeader("Cache-Control","no-store");
  if(request.method!=="POST"){response.setHeader("Allow","POST");return response.status(405).json({error:"Método no permitido."});}
  try{
    const data=await handleArcaGateway({body:request.body,authorization:typeof request.headers.authorization==="string"?request.headers.authorization:"",env:process.env});
    return response.status(200).json(data);
  }catch(error){
    // Do not expose raw SOAP, credentials, JWT, private keys, response XML or SQL details.
    return response.status(error instanceof GatewayError?error.status:503).json({error:error instanceof GatewayError?error.message:"ARCA no respondió de forma verificable. Consultá antes de emitir nuevamente."});
  }
}
