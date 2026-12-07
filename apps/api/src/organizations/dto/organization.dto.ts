import {
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsOptional,
  ValidateNested,
  IsObject,
  IsBoolean,
  IsIn,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

class TaxConfigDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  vatRegistered?: boolean;

  @ApiProperty({ required: false, enum: ['quarterly', 'monthly'] })
  @IsOptional()
  @IsIn(['quarterly', 'monthly'])
  filingFrequency?: 'quarterly' | 'monthly';

  @ApiProperty({ required: false, example: 'Dubai' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  defaultEmirate?: string;
}

class AddressDto {
  @IsOptional()
  @IsString()
  line1?: string;

  @IsOptional()
  @IsString()
  line2?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  state?: string;

  @IsOptional()
  @IsString()
  postalCode?: string;

  @IsOptional()
  @IsString()
  country?: string;
}

class BrandingDto {
  @IsOptional()
  @IsString()
  tagline?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  website?: string;

  @IsOptional()
  @IsString()
  instagramUrl?: string;

  @ApiProperty({ required: false, description: 'Company Tax Registration Number (TRN)' })
  @IsOptional()
  @IsString()
  trn?: string;

  @IsOptional()
  @IsString()
  bankName?: string;

  @IsOptional()
  @IsString()
  accountName?: string;

  @IsOptional()
  @IsString()
  accountNumber?: string;

  @IsOptional()
  @IsString()
  invoiceBanner?: string;

  @IsOptional()
  @IsString()
  invoiceSignature?: string;

  @IsOptional()
  @IsString()
  invoiceOffer1?: string;

  @IsOptional()
  @IsString()
  invoiceOffer2?: string;

  @IsOptional()
  @IsString()
  invoiceOffer3?: string;

  @IsOptional()
  @IsString()
  invoiceOffer4?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'invoiceAccent must be a hex color like #DC2626' })
  invoiceAccent?: string;

  @IsOptional()
  @IsBoolean()
  showInvoiceLogo?: boolean;

  @IsOptional()
  @IsBoolean()
  whatsappAutoOnboarding?: boolean;

  @IsOptional()
  @IsBoolean()
  portalAnnouncementEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  portalAnnouncement?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  portalAnnouncementSpeed?: number;
}

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Acme Inc' })
  @IsString()
  @MinLength(2)
  name!: string;

  @ApiProperty({ example: 'acme-inc' })
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  @Matches(/^[a-z0-9-]+$/, { message: 'Slug must be lowercase alphanumeric with hyphens' })
  slug!: string;

  @ApiProperty({ example: 'USD', required: false })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ example: 'America/New_York', required: false })
  @IsOptional()
  @IsString()
  timezone?: string;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  logo?: string | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => BrandingDto)
  branding?: BrandingDto;
}

export class UpdateOrganizationDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @IsString()
  logo?: string | null;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => BrandingDto)
  branding?: BrandingDto;

  @ApiProperty({
    required: false,
    description: 'Units of each currency per 1 USD, e.g. { CNY: 7.25, EUR: 0.92 }',
  })
  @IsOptional()
  @IsObject()
  fxRates?: Record<string, number>;

  @ApiProperty({
    required: false,
    description: 'Currency used when entering purchase/shipping costs on expenses',
    example: 'CNY',
  })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  costCurrency?: string;

  @ApiProperty({
    required: false,
    description: 'Currency used for dashboard totals display',
    example: 'USD',
  })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  dashboardCurrency?: string;

  @ApiProperty({
    required: false,
    description: 'When false, dashboard and expenses skip FX conversion',
  })
  @IsOptional()
  @IsBoolean()
  fxEnabled?: boolean;

  @ApiProperty({ required: false, description: 'UAE VAT filing preferences' })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => TaxConfigDto)
  taxConfig?: TaxConfigDto;
}
