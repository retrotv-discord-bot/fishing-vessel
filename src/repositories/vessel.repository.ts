import { Prisma, PrismaClient } from "../../generated/prisma/client";
import prisma from "../config/datasource";
import VesselAlreadyExistsError from "../errors/vessel-already-exists.error";

import type Vessel from "../entities/vessel.entity";
import { TransactionClient } from "../../generated/prisma/internal/prismaNamespace";

export default class VesselRepository {
    private readonly client: PrismaClient | TransactionClient;

    constructor(client?: TransactionClient) {
        this.client = client ?? prisma;
    }

    public async create(vessel: Vessel): Promise<Vessel> {
        try {
            return await this.client.vessels.create({
                data: vessel,
            });
        } catch (err: unknown) {
            // 복합키(name, channelId) unique 제약 위반 시 커스텀 에러로 변환
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
                throw new VesselAlreadyExistsError(vessel.name);
            }

            throw err;
        }
    }

    public async findById(vesselName: string, vesselChannelId: string): Promise<Vessel | null> {
        return await this.client.vessels.findUnique({
            where: {
                vesselId: {
                    name: vesselName,
                    channelId: vesselChannelId,
                },
            },
        });
    }

    public async findByNameAndChannelId(vesselName: string, channelId: string): Promise<Vessel | null> {
        return await this.client.vessels.findFirst({
            where: {
                name: vesselName,
                channelId: channelId,
            },
        });
    }

    public async findByChannelId(channelId: string): Promise<Vessel[]> {
        return await this.client.vessels.findMany({
            where: {
                channelId: channelId,
            },
        });
    }

    public async findSevenDaysOldVessels(): Promise<Vessel[]> {
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        return await this.client.vessels.findMany({
            where: {
                createdAt: {
                    lt: sevenDaysAgo,
                },
            },
        });
    }

    public async deleteVessel(vesselName: string, vesselChannelId: string): Promise<void> {
        // 어선 삭제
        await this.client.vessels.delete({
            where: {
                vesselId: {
                    name: vesselName,
                    channelId: vesselChannelId,
                },
            },
        });
    }

    public async deleteMany(vesselName: string, channelId: string): Promise<void> {
        await this.client.vessels.deleteMany({
            where: {
                name: vesselName,
                channelId: channelId,
            },
        });
    }

    public async deleteAll(vessels: Vessel[]): Promise<void> {
        if (vessels.length === 0) {
            return;
        }

        // 복합키(name, channelId)는 in 조건을 쓸 수 없으므로 OR 조건으로 묶어서 삭제
        await this.client.vessels.deleteMany({
            where: {
                OR: vessels.map((v) => ({
                    name: v.name,
                    channelId: v.channelId,
                })),
            },
        });
    }

    public async isExists(vesselName: string, channelId: string): Promise<boolean> {
        return (
            (await this.client.vessels.findFirst({
                where: {
                    name: vesselName,
                    channelId: channelId,
                },
            })) !== null
        );
    }

    public async findVesselsName(
        vesselsName: string,
        channelId: string,
        crewId?: string,
        position?: string,
    ): Promise<string[]> {
        /*
         * select S.NAME
         *  from VESSELS S
         * where S.NAME like '%' || :vesselsName || '%'
         *   and S.CHANNEL_ID = :channelId
         *   and exists (select 1
         *                 from VESSELS_CREWS SC
         *                where SC.VESSEL_NAME       = S.NAME
         *                  and SC.VESSEL_CHANNEL_ID = S.CHANNEL_ID
         *                  and SC.CREW_ID           = :crewId     -- optional
         *                  and SC.POSITION          = :position)  -- optional
         */
        const results = await this.client.vessels.findMany({
            where: {
                name: {
                    contains: vesselsName,
                },
                channelId: channelId,
                crews: {
                    some: {
                        ...(crewId ? { crewId: crewId } : {}),
                        ...(position ? { position: position } : {}),
                    },
                },
            },
            select: {
                name: true,
            },
        });

        // (name, channelId)가 복합 PK이므로 같은 채널 내 이름 중복은 없음
        return results.map((vessel) => vessel.name);
    }
}
