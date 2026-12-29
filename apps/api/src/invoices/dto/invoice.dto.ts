import { ValidateIf, IsString, IsNumber, IsOptional, IsBoolean, IsArray, ValidateNested, Min, IsDateString, IsNotEmpty, IsIn, MinLength, MaxLength, Matches, ArrayMaxSize, ArrayMinSize } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { FULFILLMENT_STATUS_VALUES } from '@flowbooks/shared';

export class InvoiceItemDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  productId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  description!: string;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  quantity!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  taxRate?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  imageUrl?: string;
}

class ShipmentContactDto {
  @IsString()
  @MaxLength(60)
  phone!: string;

  @IsString()
  @MaxLength(200)
  addressLine2!: string;

  @IsString()
  @MaxLength(120)
  city!: string;

  @IsString()
  @MaxLength(120)
  region!: string;

  @IsString()
  @MaxLength(40)
  postcode!: string;

  @IsString()
  @MaxLength(120)
  country!: string;
}

export class CreateInvoiceDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => ShipmentContactDto)
  shipmentContact?: ShipmentContactDto;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  shipmentTrackingCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  partnerOrderNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  endRecipientName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  endRecipientAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  shipmentCarrier?: string | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  shipmentWeightKg?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  dropshippingPartner?: boolean;

  @ApiProperty()
  @IsString()
  customerId!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  discount?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  shipping?: number;

  @ApiProperty({ required: false, description: 'VAT percent (5 = 5%). 0 = off.' })
  @IsOptional()
  @IsNumber()
  taxRate?: number;

  @ApiProperty({ required: false, enum: ['AIR', 'SEA', 'LOCAL'] })
  @IsOptional()
  @IsIn(['AIR', 'SEA', 'LOCAL'])
  shippingMethod?: 'AIR' | 'SEA' | 'LOCAL';

  @ApiProperty({ required: false, enum: ['DDP', 'LCL', 'LOCAL'] })
  @IsOptional()
  @IsIn(['DDP', 'LCL', 'LOCAL'])
  shippingTerms?: 'DDP' | 'LCL' | 'LOCAL';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  shippingFromCountry?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  shippingToCountry?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MinLength(1)
  number?: string;

  @ApiProperty({
    required: false,
    description:
      'Client-generated idempotency key. Repeating a create with the same key returns the original invoice.',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(80)
  @Matches(/^[A-Za-z0-9_-]+$/)
  clientRequestId?: string;

  @ApiProperty({ type: [InvoiceItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items!: InvoiceItemDto[];
}

export class UpdateInvoiceDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => ShipmentContactDto)
  shipmentContact?: ShipmentContactDto;

  @IsOptional()
  @IsBoolean()
  dropshippingPartner?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  partnerOrderNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  endRecipientName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  endRecipientAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  shipmentCarrier?: string | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  shipmentWeightKg?: number | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MinLength(1)
  number?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency?: string;

  @ApiProperty({ required: false })
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  issueDate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  discount?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  shipping?: number;

  @ApiProperty({ required: false, description: 'VAT percent (5 = 5%). 0 = off.' })
  @IsOptional()
  @IsNumber()
  taxRate?: number;

  @ApiProperty({ required: false, enum: ['AIR', 'SEA', 'LOCAL'] })
  @IsOptional()
  @IsIn(['AIR', 'SEA', 'LOCAL'])
  shippingMethod?: 'AIR' | 'SEA' | 'LOCAL';

  @ApiProperty({ required: false, enum: ['DDP', 'LCL', 'LOCAL'] })
  @IsOptional()
  @IsIn(['DDP', 'LCL', 'LOCAL'])
  shippingTerms?: 'DDP' | 'LCL' | 'LOCAL';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  shippingFromCountry?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  shippingToCountry?: string;

  @ApiProperty({ required: false, enum: FULFILLMENT_STATUS_VALUES, nullable: true })
  @IsOptional()
  @IsIn(FULFILLMENT_STATUS_VALUES)
  fulfillmentStatus?: (typeof FULFILLMENT_STATUS_VALUES)[number] | null;

  @ApiProperty({ required: false, type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @IsString({ each: true })
  @MaxLength(550_000, { each: true })
  @Matches(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/, { each: true })
  qcPhotos?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(550000)
  packagePhoto?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  requireQcApproval?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  warehouseConsentPhone?: string;

  @IsOptional()
  @IsBoolean()
  skipWarehouseNotification?: boolean;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  localTrackingNumber?: string | null;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  internationalTrackingNumber?: string | null;

  @ApiProperty({ type: [InvoiceItemDto], required: false })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InvoiceItemDto)
  items?: InvoiceItemDto[];
}

export class CreatePaymentDto {
  @ApiProperty({ example: 500, description: 'Amount received from the customer' })
  @IsNumber()
  @Min(0.01)
  amount!: number;

  @ApiProperty({ required: false, description: 'Part of the total payment paid from the same-currency customer wallet' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  walletAmount?: number;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
  walletRequestId?: string;

  @ApiProperty({ required: false, description: 'Payment date (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  paidAt?: string;

  @ApiProperty({ required: false, enum: ['CASH', 'BANK', 'CARD', 'MOBILE', 'OTHER'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK', 'CARD', 'MOBILE', 'OTHER'])
  method?: 'CASH' | 'BANK' | 'CARD' | 'MOBILE' | 'OTHER';

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
