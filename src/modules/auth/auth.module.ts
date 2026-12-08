import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { authThrottlerModule } from './auth-throttler.config';
import { OwnerStoresController } from './owner-stores.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';
import { CustomerAuthGuard } from './guards/customer-auth.guard';
import { StoreAuthGuard } from './guards/store-auth.guard';
import { EmailVerificationService } from './services/email-verification.service';
import { MailService } from './services/mail.service';
import { PasswordService } from './services/password.service';
import { TokenService } from './services/token.service';
import { BusinessVerificationService } from './services/business-verification.service';
import { OwnerAlertService } from './services/owner-alert.service';
import { LandingRebuildService } from './services/landing-rebuild.service';

@Module({
  imports: [JwtModule.register({}), authThrottlerModule],
  controllers: [AuthController, OwnerStoresController],
  providers: [
    AuthService,
    AuthThrottlerGuard,
    BusinessVerificationService,
    EmailVerificationService,
    LandingRebuildService,
    MailService,
    OwnerAlertService,
    PasswordService,
    TokenService,
    StoreAuthGuard,
    CustomerAuthGuard,
  ],
  exports: [
    StoreAuthGuard,
    CustomerAuthGuard,
    AuthThrottlerGuard,
    MailService,
    TokenService,
    PasswordService,
  ],
})
export class AuthModule {}
