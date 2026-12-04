import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { ExporterController } from "./exporter.module";
import type { PrismaService } from "../prisma/prisma.service";

describe("Exporter controller tenant boundaries", () => {
  const actor = { user: { sub: "user-1" } };
  const db = {
    organizationMember: { findUnique: jest.fn() },
    exporterProfile: { findUnique: jest.fn() },
    exporterDirectory: { findMany: jest.fn() },
    exporterOrder: { findMany: jest.fn() },
    exporterAttachment: { findFirst: jest.fn() },
  };
  const controller = new ExporterController(db as unknown as PrismaService);
  beforeEach(() => jest.resetAllMocks());
  it("denies a non-member before reading exporter data", async () => {
    db.organizationMember.findUnique.mockResolvedValue(null);
    await expect(controller.workspace("org-2", actor)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(db.exporterOrder.findMany).not.toHaveBeenCalled();
  });
  it("scopes every workspace query to the authorized organization", async () => {
    db.organizationMember.findUnique.mockResolvedValue({ role: "OWNER" });
    db.exporterProfile.findUnique.mockResolvedValue(null);
    db.exporterDirectory.findMany.mockResolvedValue([]);
    db.exporterOrder.findMany.mockResolvedValue([]);
    expect(await controller.workspace("org-1", actor)).toEqual({
      profile: null,
      directory: [],
      orders: [],
    });
    expect(db.exporterOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: "org-1" } }),
    );
    expect(db.exporterDirectory.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: "org-1" } }),
    );
  });
  it("never fetches an attachment without organization and order scope", async () => {
    db.organizationMember.findUnique.mockResolvedValue({ role: "ACCOUNTANT" });
    db.exporterAttachment.findFirst.mockResolvedValue(null);
    await expect(
      controller.file("org-1", actor, "order-1", "file-other-org"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.exporterAttachment.findFirst).toHaveBeenCalledWith({
      where: {
        organizationId: "org-1",
        orderId: "order-1",
        id: "file-other-org",
      },
    });
  });
  it("allows an explicitly granted employee to open module 1, but not change its profile", async () => {
    db.organizationMember.findUnique.mockResolvedValue({ role: "EMPLOYEE", permissions: ["trade.exporter1.access"] });
    db.exporterProfile.findUnique.mockResolvedValue(null);
    db.exporterDirectory.findMany.mockResolvedValue([]);
    db.exporterOrder.findMany.mockResolvedValue([]);
    await expect(controller.workspace("org-1", actor)).resolves.toEqual({profile:null,directory:[],orders:[]});
    await expect(controller.profile("org-1", actor, {})).rejects.toBeInstanceOf(ForbiddenException);
    db.organizationMember.findUnique.mockResolvedValue({role:"EMPLOYEE",permissions:["trade.exporter2.access"]});
    await expect(controller.workspace("org-1",actor)).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("does not let accountants replace the exporter company profile", async () => {
    db.organizationMember.findUnique.mockResolvedValue({ role: "ACCOUNTANT" });
    await expect(controller.profile("org-1", actor, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});


describe("Exporter quotation approval and conversion", () => {
  const actor = {user:{sub:"staff"}};
  const order = {
    customerId:"buyer", supplierId:"supplier", date:"2026-12-04", currency:"USD", purchaseCurrency:"CNY",
    lines:[{productId:"product",description:"Goods",quantity:2,purchasePrice:10,salePrice:25,packages:0,netWeight:0,grossWeight:0,cbm:0}],
    purchase:{},customs:{declaredQuantity:0,declaredValue:0,currency:"USD"},tax:{vatInvoiceAmount:0,vatAmount:0,rmbRate:7,treatment:"UNCONFIRMED"},shipment:{status:"PENDING"}
  };
  const customer={name:"Buyer",address:"Dubai"};
  const profile={englishName:"Exporter",address:"China",currency:"USD"};
  const tx={
    $queryRaw:jest.fn(),
    exporterOrder:{findUnique:jest.fn()},
    exporterProfile:{findUnique:jest.fn().mockResolvedValue({data:profile})},
    exporterSequence:{upsert:jest.fn().mockResolvedValue({next:2})},
    exporterDocument:{create:jest.fn(),update:jest.fn()},
    exporterAudit:{create:jest.fn()}
  };
  const db={
    organizationMember:{findUnique:jest.fn().mockResolvedValue({role:"OWNER"})},
    $transaction:async (fn:(t:typeof tx)=>unknown)=>fn(tx)
  };
  const controller=new ExporterController(db as unknown as PrismaService);
  const quote={id:"q",number:"EXP-QUOTE-000001",kind:"QUOTE",createdAt:new Date("2026-12-04"),snapshot:{order,customer}};
  const row=(docs:unknown[])=>({id:"o",number:"EXP-ORDER-000001",data:order,parties:{customer,supplier:{name:"Factory"}},sample:false,payments:[],documents:docs,attachments:[],completedAt:null});
  beforeEach(()=>{
    jest.clearAllMocks();
    db.organizationMember.findUnique.mockResolvedValue({role:"OWNER"});
    tx.exporterProfile.findUnique.mockResolvedValue({data:profile});
    tx.exporterSequence.upsert.mockResolvedValue({next:2});
    tx.exporterDocument.create.mockImplementation(async ({data})=>({id:"pi",...data}));
    tx.exporterDocument.update.mockImplementation(async ({data})=>({...quote,...data}));
  });
  it("requires recorded approval and retains the exact accepted sale details",async()=>{
    tx.exporterOrder.findUnique.mockResolvedValue(row([quote]));
    await expect(controller.document("org",actor,"o","PI",{quotationId:"q"})).rejects.toThrow("Approve");
    const approved=await controller.approveQuotation("org",actor,"o","q",{reference:"Customer email"});
    tx.exporterOrder.findUnique.mockResolvedValue(row([approved]));
    const pi=await controller.document("org",actor,"o","PI",{quotationId:"q"});
    expect(pi.snapshot).toMatchObject({order,customer,sourceQuotationId:"q",sourceQuotationNumber:quote.number,totals:{total:50}});
    tx.exporterOrder.findUnique.mockResolvedValue(row([approved,pi]));
    expect(await controller.document("org",actor,"o","PI",{quotationId:"q"})).toEqual(pi);
    expect(tx.exporterDocument.create).toHaveBeenCalledTimes(1);
    await expect(controller.document("org",actor,"o","CI",{})).rejects.toThrow("full payment");
  });
  it("blocks payment before proforma",async()=>{
    tx.exporterOrder.findUnique.mockResolvedValue(row([quote]));
    await expect(controller.payment("org",actor,"o",{amount:10,currency:"USD",rateToOrderCurrency:1,date:"2026-12-04",method:"Bank",type:"DEPOSIT"})).rejects.toThrow("proforma invoice");
  });
});
