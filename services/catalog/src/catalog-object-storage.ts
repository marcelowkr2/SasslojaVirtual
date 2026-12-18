import {
  CreateBucketCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

@Injectable()
export class CatalogObjectStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CatalogObjectStorage.name);
  private readonly bucket = process.env.S3_BUCKET ?? "loja-products";
  private readonly publicBaseUrl = (process.env.S3_PUBLIC_URL ?? "http://localhost:9000")
    .replace(/\/+$/, "");
  private readonly client: S3Client;

  constructor() {
    const endpoint = process.env.S3_ENDPOINT;
    const accessKeyId = process.env.S3_ACCESS_KEY;
    const secretAccessKey = process.env.S3_SECRET_KEY;
    if (!endpoint || !accessKeyId || !secretAccessKey) {
      throw new Error("S3-compatible storage configuration is required");
    }

    this.client = new S3Client({
      endpoint,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  async onModuleInit() {
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      try {
        await this.ensureBucket();
        return;
      } catch (error) {
        if (attempt === 20) {
          this.logger.error(
            "Could not initialize the product image bucket",
            error instanceof Error ? error.stack : String(error),
          );
          throw error;
        }
        this.logger.warn(`Object storage is not ready (attempt ${attempt}/20); retrying`);
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  private async ensureBucket() {
    try {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      const name = errorName(error);
      if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") {
        throw error;
      }
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    }
    await this.client.send(new PutBucketPolicyCommand({
      Bucket: this.bucket,
      Policy: JSON.stringify({
        Version: "2012-10-17",
        Statement: [{
          Effect: "Allow",
          Principal: "*",
          Action: ["s3:GetObject"],
          Resource: [`arn:aws:s3:::${this.bucket}/*`],
        }],
      }),
    }));
  }

  async onModuleDestroy() {
    this.client.destroy();
  }

  async upload(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentLength: body.length,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }));
    return this.publicUrl(key);
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({
      Bucket: this.bucket,
      Key: key,
    }));
  }

  publicUrl(key: string) {
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    return `${this.publicBaseUrl}/${this.bucket}/${encodedKey}`;
  }
}

function errorName(error: unknown) {
  return typeof error === "object" && error !== null && "name" in error
    ? String(error.name)
    : undefined;
}
