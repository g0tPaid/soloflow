import { Matches, IsBoolean, IsString, IsEmail, IsOptional, IsObject, IsIn, IsNumber, Min, Max } from 'class-validator';
import { CUSTOMER_TIERS, type CustomerTier, CURRENCIES, LEAD_SOURCES, type LeadSource } from '@flowbooks/shared';
import { ApiProperty } from '@nestjs/swagger';
import { PartialType } from '@nestjs/swagger';

export class CreateCustomerDto {
  @IsOptional()
  @IsBoolean()
  sendWhatsAppWelcome?: boolean;

  @ApiProperty({ required: false, nullable: true, enum: [...CUSTOMER_TIERS] })
  @IsOptional()
  @IsIn([...CUSTOMER_TIERS])
  customerTier?: CustomerTier | null;

  @ApiProperty({ required: false, nullable: true, enum: [...LEAD_SOURCES] })
  @IsOptional()
  @IsIn([...LEAD_SOURCES])
  leadSource?: LeadSource | null;

  @IsOptional()
  @IsBoolean()
  isDropshipper?: boolean;

  @IsOptional()
  @Matches(/^[0-9]{4}$/, { message: 'Dropshipper number must be exactly four digits' })
  dropshipperNumber?: string;

  @IsOptional()
  @Matches(/^[a-z0-9]{0,12}$/i, { message: 'Use up to 12 letters or numbers for the prefix' })
  dropshipperPrefix?: string;

  @ApiProperty()
  @IsString()
  name!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ required: false, nullable: true })
  @IsOptional()
  @Matches(/^\+[1-9]\d{6,14}$/, { message: 'Enter an additional phone with international country code' })
  alternatePhone?: string | null;

  @ApiProperty({ required: false, example: 'INR' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsObject()
  address?: Record<string, string>;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  taxId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {
  @IsOptional()
  @IsBoolean()
  whatsappMembershipConsent?: boolean;
}


export class UpdateCustomerWalletDto {
  @ApiProperty({ example: 250.00, minimum: 0, maximum: 9999999999.99, description: 'Manually managed wallet balance. No currency conversion is applied.' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9999999999.99)
  balance!: number;

  @ApiProperty({ example: 'AED', enum: CURRENCIES.map((currency) => currency.code) })
  @IsIn(CURRENCIES.map((currency) => currency.code))
  currency!: string;
}
