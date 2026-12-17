import {
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';

export class ExpenseLineItemDto {
  @ApiProperty()
  @IsString()
  id!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCostCny?: number;
}

export class UpdateExpenseCostsDto {
  @ApiProperty({ type: [ExpenseLineItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExpenseLineItemDto)
  items!: ExpenseLineItemDto[];

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  costRateCurrency?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  costRateCny?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  shippingCost?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  shippingCostCny?: number;
}

export class CreateExpenseItemDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  description!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty()
  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @ApiProperty()
  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @ApiProperty({ description: 'Cost each in org cost-entry currency', required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCostCny?: number;
}

export class CreateExpenseDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  vendorId!: string;

  @ApiProperty({ description: 'Original invoice number from outside the app' })
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  number!: string;

  @ApiProperty({ example: '2024-01-15' })
  @IsDateString()
  issueDate!: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ required: false, description: 'Shipping charged to customer (sale currency)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  shipping?: number;

  @ApiProperty({ required: false, description: 'Actual shipping cost in org cost currency' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  shippingCostCny?: number;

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

  @ApiProperty({
    required: false,
    description: 'Purchase VAT percent paid to the vendor (UAE input VAT). 5 = 5%.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  inputTaxRate?: number;

  @ApiProperty({ type: [CreateExpenseItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateExpenseItemDto)
  items!: CreateExpenseItemDto[];
}

export const OPERATING_EXPENSE_CATEGORIES = ['EMPLOYEE', 'OFFICE', 'MARKETING', 'NON_INVOICE_CUSTOMER', 'DROPSHIPPING_ORDER'] as const;
export class CreateOperatingExpenseDto {
  @IsIn(OPERATING_EXPENSE_CATEGORIES)
  category!: typeof OPERATING_EXPENSE_CATEGORIES[number];

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  payee?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsDateString()
  expenseDate!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount!: number;
}
