import { describe, expect, it } from "vitest";
import {
  exporterOrderSchema,
  exporterDirectorySchemas,
  exporterPaymentSchema,
  exportCompletionIssues,
  exportTotals,
  exportCurrentDocumentKinds,
  exporterQuoteMatches,
  exporterLatestQuote,
  module2CompanyHeader,
  module2BankSeller,
  module2ValidityDate,
  module2QuoteSignature,
} from "./exporter";

const order = exporterOrderSchema.parse({
  customerId: "sample-overseas-customer",
  supplierId: "sample-domestic-factory",
  date: "2026-11-27",
  currency: "USD",
  purchaseCurrency: "CNY",
  lines: [
    {
      productId: "sample-motor",
      description: "SAMPLE: electric curtain motor",
      quantity: 1,
      purchasePrice: 250,
      salePrice: 100,
      packages: 1,
      netWeight: 1,
      grossWeight: 1.5,
      cbm: 0.01,
    },
  ],
  purchase: {},
  customs: { declaredQuantity: 0, declaredValue: 0, currency: "USD" },
  tax: {
    vatInvoiceAmount: 0,
    vatAmount: 0,
    rmbRate: 7,
    treatment: "UNCONFIRMED",
  },
  shipment: { status: "PENDING" },
});
describe("isolated exporter transaction rules", () => {
  it("stores a separate optional Chinese supplier company name", () => {
    expect(exporterDirectorySchemas.suppliers.parse({name:"Example Trading",chineseName:"示例贸易有限公司"}).chineseName).toBe("示例贸易有限公司");
    expect(exporterDirectorySchemas.suppliers.parse({name:"Existing supplier"}).chineseName).toBe("");
  });
  it("stores optional supplier WeChat IDs and accepts older supplier records", () => {
    expect(exporterDirectorySchemas.suppliers.parse({name:"Factory", wechatId:" factory_123 "}).wechatId).toBe("factory_123");
    expect(exporterDirectorySchemas.suppliers.parse({name:"Factory"}).wechatId).toBe("");
    expect(exporterDirectorySchemas.customers.safeParse({name:"Buyer",wechatId:"buyer_123"}).success).toBe(false);
  });
  it("calculates partial and converted payments without mixing purchase currency", () => {
    const deposit = exporterPaymentSchema.parse({
      amount: 40,
      currency: "USD",
      rateToOrderCurrency: 1,
      date: "2026-11-27",
      method: "Bank transfer",
      type: "DEPOSIT",
    });
    const balance = exporterPaymentSchema.parse({
      amount: 420,
      currency: "CNY",
      rateToOrderCurrency: 1 / 7,
      date: "2026-11-27",
      method: "Bank transfer",
      type: "BALANCE",
    });
    expect(exportTotals(order, [deposit])).toEqual({
      total: 100,
      purchase: 250,
      paid: 40,
      outstanding: 60,
      rmbEquivalent: 700,
    });
    expect(exportTotals(order, [deposit, balance]).outstanding).toBe(0);
  });
  it("rejects negative prices, invalid dates, inconsistent weight and invalid rates", () => {
    expect(
      exporterOrderSchema.safeParse({
        ...order,
        lines: [{ ...order.lines[0], salePrice: -1 }],
      }).success,
    ).toBe(false);
    expect(
      exporterOrderSchema.safeParse({ ...order, date: "2026-02-31" }).success,
    ).toBe(false);
    expect(
      exporterOrderSchema.safeParse({
        ...order,
        lines: [{ ...order.lines[0], grossWeight: 0 }],
      }).success,
    ).toBe(false);
    expect(
      exporterOrderSchema.safeParse({
        ...order,
        tax: { ...order.tax, rmbRate: 0 },
      }).success,
    ).toBe(false);
  });
  it("never treats generated commercial documents as official customs or confirmed tax records", () => {
    const issues = exportCompletionIssues(order, [], ["PI", "CI", "PL"], []);
    expect(issues).toContain("Official customs declaration");
    expect(issues).toContain("Tax accountant confirmation");
    expect(issues).toContain("Factory payment and fapiao");
    expect(issues).toContain("Delivery and shipping documents");
  });
  it("preserves old documents but requires refreshed CI and PL after product changes", () => {
    const docs = ["PI", "CI", "PL"].map((kind) => ({
      kind,
      snapshot: { order },
    }));
    expect(exportCurrentDocumentKinds(order, docs)).toEqual(["PI", "CI", "PL"]);
    expect(
      exportCurrentDocumentKinds(
        { ...order, lines: [{ ...order.lines[0], quantity: 2 }] },
        docs,
      ),
    ).toEqual(["PI"]);
  });
});

describe("quotation conversion terms", () => {
  const customer = {name:"Buyer", address:"London"};
  const snapshot = {order, customer};
  it("retains exact quoted customer, description, quantity, price and currency", () => {
    expect(exporterQuoteMatches(order, customer, snapshot)).toBe(true);
    expect(exporterQuoteMatches({...order,currency:"EUR"},customer,snapshot)).toBe(false);
    expect(exporterQuoteMatches({...order,lines:[{...order.lines[0],quantity:2}]},customer,snapshot)).toBe(false);
    expect(exporterQuoteMatches({...order,lines:[{...order.lines[0],salePrice:101}]},customer,snapshot)).toBe(false);
    expect(exporterQuoteMatches({...order,lines:[{...order.lines[0],description:"Different"}]},customer,snapshot)).toBe(false);
    expect(exporterQuoteMatches(order,{...customer,name:"Another buyer"},snapshot)).toBe(false);
    expect(exporterQuoteMatches({...order,lines:[{...order.lines[0],purchasePrice:300,hsCode:"123456"}]},customer,snapshot)).toBe(true);
  });
  it("only uses the most recent quotation revision", () => {
    expect(exporterLatestQuote([{id:"1",kind:"QUOTE",createdAt:"2026-12-01"},{id:"2",kind:"QUOTE",createdAt:"2026-12-02"},{id:"3",kind:"PI",createdAt:"2026-12-03"}])?.id).toBe("2");
  });
});

describe("Module 2 legal company header", () => {
  it("corrects the known company identity without altering payment details", () => {
    const seller = {name:"Xiamen Ajmal Seven Color Trading Co., Ltd.",chineseName:"",address:"Old address",bankAccount:"example",uscc:"example"};
    expect(module2CompanyHeader(seller)).toEqual({...seller,name:"Xiamen Ajmal Seven Color Trading Co., Ltd.",chineseName:"厦门安杰七彩贸易有限公司",address:"厦门市湖里区昌宾路79号",email:"info@sevencolortrading.com",website:"www.sevencolortrading.com"});
    expect(module2CompanyHeader({...seller,name:seller.name+" — SAMPLE"}).name).toContain("SAMPLE");
    const other = {...seller,name:"Other Exporter"};
    expect(module2CompanyHeader(other)).toEqual(other);
  });
});

describe("Module 2 saved bank accounts and validity",()=>{
  it("selects only the chosen account and binds the quotation to that account",()=>{
    const seller={name:"Exporter",bankName:"Legacy bank",bankAccount:"000",swift:"LEGACY"};
    const bank={id:"bank-1",bankName:"Example bank",bankAccount:"1234",beneficiary:"Exporter",currency:"USD"};
    expect(module2BankSeller(seller,{bankId:bank.id},[bank])).toMatchObject({name:"Exporter",bankName:"Example bank",bankAccount:"1234",swift:"",bankBeneficiary:"Exporter",bankCurrency:"USD"});
    expect(module2BankSeller(seller,{},[bank])).toEqual(seller);
    expect(()=>module2BankSeller(seller,{bankId:"unknown"},[bank])).toThrow("available");
    expect(module2QuoteSignature({bankId:"bank-1"})).not.toBe(module2QuoteSignature({bankId:"bank-2"}));
    expect(module2QuoteSignature({bankId:""})).toBe(module2QuoteSignature({}));
  });
  it("calculates expiry without timezone shifts",()=>{
    expect(module2ValidityDate("2026-12-25",14)).toBe("2027-01-08");
    expect(module2ValidityDate("2028-02-22",7)).toBe("2028-02-29");
    expect(module2ValidityDate("",30)).toBe("");
  });
});

describe("Module 2 product description",()=>{
  it("requires reapproval when the product or service scope changes",()=>{
    const row={product:"Consultation",productDescription:"Initial consultation\nWritten report"};
    expect(module2QuoteSignature(row)).not.toBe(module2QuoteSignature({...row,productDescription:"Different scope"}));
    expect(module2QuoteSignature({product:"Consultation"})).toBe(module2QuoteSignature({product:"Consultation",productDescription:""}));
  });
});
