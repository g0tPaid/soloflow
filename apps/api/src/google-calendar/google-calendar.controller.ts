import {BadRequestException,Body,Controller,Delete,Get,Headers,Param,Post,Query,Req,Res,UseGuards} from '@nestjs/common';
import type {Request,Response} from 'express';
import {TENANT_HEADER} from '@flowbooks/shared';
import {JwtAuthGuard} from '../auth/jwt-auth.guard';
import {TenantMemberGuard} from '../common/tenant-member.guard';
import {GoogleCalendarService} from './google-calendar.service';
type AuthRequest={user:{sub:string}};
const cookie='soloflow_google_oauth';
const cookieOptions={httpOnly:true,secure:true,sameSite:'lax' as const,path:'/api/v1/google-calendar/callback'};
@Controller('google-calendar')
export class GoogleCalendarController{
 constructor(private readonly service:GoogleCalendarService){}
 @Get('customers/:id')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 status(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest,@Param('id') id:string){return this.service.status(org,req.user.sub,id);}
 @Post('customers/:id/connect')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 async connect(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest,@Param('id') id:string,@Res({passthrough:true}) res:Response){
  const result=await this.service.begin(org,req.user.sub,id);
  res.cookie(cookie,result.proof,{...cookieOptions,maxAge:600000});
  return {url:result.url};
 }
 @Get('callback')
 async callback(@Query('state') state:unknown,@Query('code') code:unknown,@Req() req:Request,@Res() res:Response){
  res.setHeader('Referrer-Policy','no-referrer');
  res.clearCookie(cookie,cookieOptions);
  const proof=req.headers.cookie?.split(';').map(v=>v.trim()).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1)??'';
  try{
   if(typeof state!=='string'||typeof code!=='string')throw new BadRequestException('Connection cancelled');
   const path=await this.service.finish(state,code,proof);
   return res.redirect(303,path);
  }catch{return res.redirect(303,'/customers?googleCalendar=connection_failed');}
 }
 @Delete('connection')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 disconnect(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest){return this.service.disconnect(org,req.user.sub);}
 @Post('customers/:id/meetings')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 create(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest,@Param('id') id:string,@Body() body:unknown){return this.service.create(org,req.user.sub,id,body);}
 @Post('customers/:id/meetings/:meetingId/whatsapp')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 sendWhatsApp(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest,@Param('id') id:string,@Param('meetingId') meetingId:string,@Body() body:{consent?:unknown}){return this.service.sendWhatsApp(org,req.user.sub,id,meetingId,body?.consent);}
 @Post('customers/:id/meetings/:meetingId/refresh')
 @UseGuards(JwtAuthGuard,TenantMemberGuard)
 refresh(@Headers(TENANT_HEADER) org:string,@Req() req:AuthRequest,@Param('id') id:string,@Param('meetingId') meetingId:string){return this.service.refresh(org,req.user.sub,id,meetingId);}
}
