import {
  CreateBucketCommand,
  DeleteObjectCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";

@Injectable()
export class TenantObjectStorage implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TenantObjectStorage.name);
  private readonly bucket = process.env.S3_BUCKET ?? "loja-products";
  private readonly publicBaseUrl = (process.env.S3_PUBLIC_URL ?? "http://localhost:9000").replace(/\/+$/, "");
  private readonly client: S3Client;

  constructor() {
    this.client = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      region: "us-east-1",
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY ?? "",
        secretAccessKey: process.env.S3_SECRET_KEY ?? "",
      },
    });
  }

  async onModuleInit() {
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      try {
        await this.ensureBucket();
        return;
      } catch (error) {
        if (attempt === 20) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }

  async onModuleDestroy() {
    this.client.destroy();
  }

  private async ensureBucket() {
    try {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    } catch (error) {
      const name = typeof error === "object" && error && "name" in error ? String(error.name) : "";
      if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes(name)) throw error;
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

  async upload(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: body,
      ContentLength: body.length,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }));
    return `${this.publicBaseUrl}/${this.bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
