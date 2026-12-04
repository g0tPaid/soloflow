import { createTradeDocument, invoiceCents, validateTradeChange } from './integrity';
const deal={id:'deal1',number:'M2-A',step:3,customer:'Buyer',customerAddress:'Address',customerCountry:'UAE',product:'Motor',unit:'pcs',qty:1,unitPrice:100,unitCost:250,currency:'USD',date:'2026-11-27',incoterm:'FCA Xiamen',paymentTerms:'Advance',invoiceAccepted:true,buyerAccepted:true,hsCode:'SAMPLE',origin:'China',contractNo:'SAMPLE',portLoading:'Xiamen',portDestination:'Dubai'};
const seller={name:'Sample exporter',address:'Sample address',uscc:'91350200MAE8W9E67A',bankAccount:'sample'};
const workspace={deals:[deal],profile:seller,entries:[]};
const payment={id:'p1',dealId:deal.id,category:'self_export',currency:'USD',amount:40,rate:7,paymentReference:'TEST1'};
describe('Module 2 transaction integrity',()=>{
  it('issues sequential, independent immutable document snapshots',()=>{
    const first=createTradeDocument(workspace,deal.id,'Commercial Invoice','owner');
    const second=createTradeDocument({...workspace,documents:[first],deals:[{...deal,unitPrice:120}]},deal.id,'Commercial Invoice','owner');
    expect(first.number).toBe('M2-CI-000001');expect(second.number).toBe('M2-CI-000002');expect(first.deal.unitPrice).toBe(100);
    expect(()=>validateTradeChange({...workspace,documents:[first]},{...workspace,documents:[]},'OWNER')).toThrow('immutable');
  });
  it('protects verified bank settings',()=>expect(()=>validateTradeChange(workspace,{...workspace,profile:{...seller,bankAccount:'changed'}},'MANAGER')).toThrow('Only owners'));
  it('accepts partial receipts and rejects duplicate references and overpayment',()=>{
    expect(invoiceCents(deal)).toBe(10000);
    expect(()=>validateTradeChange(workspace,{...workspace,entries:[payment]},'OWNER')).not.toThrow();
    expect(()=>validateTradeChange({...workspace,entries:[payment]},{...workspace,entries:[payment,{...payment,id:'p2'}]},'OWNER')).toThrow('already been recorded');
    expect(()=>validateTradeChange({...workspace,entries:[payment]},{...workspace,entries:[payment,{...payment,id:'p2',paymentReference:'TEST2',amount:61}]},'OWNER')).toThrow('exceed');
  });
  it('locks posted ledger entries and completed orders',()=>{
    expect(()=>validateTradeChange({...workspace,entries:[payment]},{...workspace,entries:[{...payment,amount:25}]},'OWNER')).toThrow('locked');
    expect(()=>validateTradeChange({...workspace,deals:[{...deal,complete:true}]},{...workspace,deals:[{...deal,complete:true,unitPrice:120}]},'OWNER')).toThrow('locked');
  });
});

describe('Module 2 quotation workflow',()=>{
  const draft={...deal,step:2,quoteFlow:true,unitCost:0,piSent:false,buyerAccepted:false,invoiceAccepted:false};
  const base={...workspace,deals:[draft]};
  it('requires approval of an unchanged quotation and prevents duplicate conversion',()=>{
    const quote=createTradeDocument(base,draft.id,'Quotation','owner');
    const quoted={...base,documents:[quote]};
    expect(quote.number).toBe('M2-QT-000001');
    expect(()=>createTradeDocument(quoted,draft.id,'Proforma Invoice','owner')).toThrow('approval');
    const approved={...draft,buyerAccepted:true,quoteApprovalId:quote.id,quoteApprovalReference:'WhatsApp acceptance'};
    const ready={...quoted,deals:[approved]};
    expect(()=>createTradeDocument({...ready,deals:[{...approved,unitPrice:101}]},draft.id,'Proforma Invoice','owner')).toThrow('approval');
    const pi=createTradeDocument(ready,draft.id,'Proforma Invoice','owner');
    expect(pi.deal).toMatchObject({customer:draft.customer,product:draft.product,qty:draft.qty,unitPrice:draft.unitPrice,currency:draft.currency,sourceQuoteNumber:quote.number});
    const converted={...ready,documents:[quote,pi]};
    expect(()=>createTradeDocument(converted,draft.id,'Proforma Invoice','owner')).toThrow('already been converted');
    const sent={...approved,piSent:true,step:3};
    const paying={...converted,deals:[sent]};
    expect(()=>validateTradeChange(converted,paying,'OWNER')).not.toThrow();
    expect(()=>createTradeDocument(paying,draft.id,'Commercial Invoice','owner')).toThrow('full customer payment');
    const fullyPaid={...paying,entries:[{...payment,amount:100}]};
    expect(()=>validateTradeChange(paying,fullyPaid,'OWNER')).not.toThrow();
    expect(createTradeDocument(fullyPaid,draft.id,'Commercial Invoice','owner').kind).toBe('Commercial Invoice');
  });
});

describe('Service transaction workflow',()=>{
  const service={...deal,step:2,transactionType:'SERVICE',quoteFlow:true,product:'Consultation fee',unit:'service',unitCost:0,incoterm:'',hsCode:'',origin:'',contractNo:'',portLoading:'',portDestination:'',piSent:false,buyerAccepted:false,invoiceAccepted:false};
  it('issues consultation quotes and final invoices without fake goods or shipping fields',()=>{
    const base={...workspace,deals:[service]};
    const quote=createTradeDocument(base,service.id,'Quotation','owner');
    const approved={...service,buyerAccepted:true,quoteApprovalId:quote.id,quoteApprovalReference:'Email acceptance'};
    const quoted={...base,deals:[approved],documents:[quote]};
    expect(()=>createTradeDocument(quoted,service.id,'Packing List','owner')).toThrow('not applicable');
    const pi=createTradeDocument(quoted,service.id,'Proforma Invoice','owner');
    const converted={...quoted,documents:[quote,pi]};
    const sent={...approved,step:3,piSent:true};
    const paying={...converted,deals:[sent]};
    expect(()=>validateTradeChange(converted,paying,'OWNER')).not.toThrow();
    expect(()=>createTradeDocument(paying,service.id,'Commercial Invoice','owner')).toThrow('full customer payment');
    const paid={...paying,entries:[{...payment,amount:100}]};
    expect(()=>validateTradeChange(paying,paid,'OWNER')).not.toThrow();
    const final=createTradeDocument(paid,service.id,'Commercial Invoice','owner');
    const invoiced={...paid,documents:[quote,pi,final]};
    expect(()=>validateTradeChange(invoiced,{...invoiced,deals:[{...sent,invoiceSent:true,complete:true}]},'OWNER')).not.toThrow();
    expect(()=>validateTradeChange(invoiced,{...invoiced,deals:[{...sent,transactionType:'GOODS'}]},'OWNER')).toThrow('locked');
  });
});

describe('Module 2 saved bank accounts',()=>{
  const bank={id:'bank-1',label:'USD account',bankName:'Example bank',beneficiary:'Exporter',bankAccount:'1234',currency:'USD'};
  it('allows owners to save bank accounts and protects against unauthorized changes',()=>{
    const next={...workspace,banks:[bank]};
    expect(()=>validateTradeChange(workspace,next,'OWNER')).not.toThrow();
    expect(()=>validateTradeChange(workspace,next,'MANAGER')).toThrow('Only owners');
    expect(()=>validateTradeChange(next,{...next,banks:[{...bank,bankAccount:'5678'}]},'OWNER')).toThrow('cannot be overwritten');
    expect(()=>validateTradeChange(next,{...next,banks:[]},'OWNER')).toThrow('cannot be overwritten');
  });
  it('archives the selected account instead of default company payment details',()=>{
    const draft={...deal,step:2,bankId:bank.id,bankInfo:''};
    const next={...workspace,deals:[draft],banks:[bank]};
    const quote=createTradeDocument(next,draft.id,'Quotation','owner');
    expect(quote.seller).toMatchObject({bankName:bank.bankName,bankAccount:bank.bankAccount,bankBeneficiary:bank.beneficiary,bankCurrency:bank.currency});
    expect(()=>validateTradeChange(next,{...next,deals:[{...draft,bankId:'invalid'}]},'OWNER')).toThrow('available');
    expect(()=>validateTradeChange(next,{...next,deals:[{...draft,bankInfo:'Other account'}]},'OWNER')).toThrow('conflicting');
  });
});
