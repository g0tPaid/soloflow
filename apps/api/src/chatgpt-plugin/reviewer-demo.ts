import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import type { LinkedCustomer } from './customer-link-identity';
import type { VerifiedCustomerSubject } from './customer-order-reader';

const DEMO_ORG = '__sc_reviewer_demo_org__';
const DEMO_CUSTOMER = '__sc_reviewer_demo_customer__';
const digest = (v: string) => createHash('sha256').update(v).digest();
const equal = (a: string,b: string) => timingSafeEqual(digest(a),digest(b));
export const demoNamespace = (s: VerifiedCustomerSubject) => s.organizationId===DEMO_ORG || s.customerId===DEMO_CUSTOMER;
export const isDemo = (s: VerifiedCustomerSubject) => s.organizationId===DEMO_ORG && s.customerId===DEMO_CUSTOMER;
export class ReviewerDemo {
  private readonly link: LinkedCustomer;
  constructor(private readonly password: string, profileSecret: string) {
    if(password.length<32 || password.length>256) throw Error('Invalid reviewer demo credential configuration.');
    this.link={organizationId:DEMO_ORG,customerId:DEMO_CUSTOMER,portalHash:createHmac('sha256',profileSecret).update('reviewer-demo-v1:'+password).digest('hex')};
  }
  authenticate(username:string,password:string): LinkedCustomer {
    if(username!=='sc-reviewer' || password.length>256 || !equal(password,this.password)) throw Error('Invalid demo login.');
    return {...this.link};
  }
  revalidate(link:LinkedCustomer): VerifiedCustomerSubject {
    if(!isDemo(link)||typeof link.portalHash!=='string'||!equal(link.portalHash,this.link.portalHash)) throw Error('Invalid demo grant.');
    return {organizationId:DEMO_ORG,customerId:DEMO_CUSTOMER};
  }
}
const fixtures = [
  {number:'DEMO-1005',issueDate:'2026-12-05T00:00:00.000Z',status:'SENT',fulfillmentStatus:'AWAITING_PAYMENT'},
  {number:'DEMO-1004',issueDate:'2026-12-04T00:00:00.000Z',status:'PAID',fulfillmentStatus:'REACHED_IN_WAREHOUSE'},
  {number:'DEMO-1003',issueDate:'2026-12-03T00:00:00.000Z',status:'PAID',fulfillmentStatus:'QC'},
  {number:'DEMO-1002',issueDate:'2026-12-02T00:00:00.000Z',status:'PAID',fulfillmentStatus:'AWAITING_SHIPMENT'},
  {number:'DEMO-1001',issueDate:'2026-12-01T00:00:00.000Z',status:'PAID',fulfillmentStatus:'SHIPPED'},
].map(o=>({...o,demo:true,shipmentCarrier:o.number==='DEMO-1001'?'Fictional Demo Carrier':null,internationalTrackingNumber:o.number==='DEMO-1001'?'DEMO-TRACK-1001':null,shippingMethod:o.number==='DEMO-1001'?'Air freight':null,updatedAt:'2026-12-07T00:00:00.000Z',fulfillmentEvents:[{createdAt:'2026-12-07T00:00:00.000Z',status:o.fulfillmentStatus}]}));
export function demoList(subject:VerifiedCustomerSubject,offset:number=0) {
  if(!isDemo(subject)||!Number.isSafeInteger(offset)||offset<0||offset>10000)throw Error('Invalid demo request.');
  return {orders:fixtures.slice(offset,offset+20),nextOffset:null,demo:true};
}
export function demoGet(subject:VerifiedCustomerSubject,number:string) {
  if(!isDemo(subject)||typeof number!=='string')throw Error('Invalid demo request.');
  const row=fixtures.find(x=>x.number===number.trim());if(!row)throw Error('Demo order not found.');
  return row;
}
